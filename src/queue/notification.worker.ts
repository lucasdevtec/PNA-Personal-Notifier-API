import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MessageStatus } from '@prisma/client';
import { type Job, UnrecoverableError, Worker } from 'bullmq';
import { APP_CONFIG, type AppEnv } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  MESSAGING_PROVIDER,
  type MessagingProvider,
  ProviderError,
} from '../providers/messaging-provider.interface.js';
import {
  buildValkeyConnectionOptions,
  formatNotificationText,
  type NotificationJobData,
} from './queue.constants.js';

@Injectable()
export class NotificationWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationWorkerService.name);
  private worker?: Worker<NotificationJobData>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppEnv,
    private readonly prisma: PrismaService,
    @Inject(MESSAGING_PROVIDER) private readonly messagingProvider: MessagingProvider,
  ) {}

  onModuleInit(): void {
    this.worker = new Worker<NotificationJobData>(
      this.config.QUEUE_NAME,
      async (job: Job<NotificationJobData>) => {
        const maxAttempts = job.opts.attempts ?? this.config.QUEUE_MAX_ATTEMPTS;
        await this.processMessage(job.data.messageId, job.attemptsMade, maxAttempts);
      },
      {
        connection: buildValkeyConnectionOptions(this.config),
        concurrency: this.config.WORKER_CONCURRENCY,
        limiter: {
          max: this.config.WORKER_RATE_LIMIT_MAX,
          duration: this.config.WORKER_RATE_LIMIT_DURATION_MS,
        },
      },
    );

    this.worker.on('completed', (job) => {
      this.logger.log(`Job ${job.id} completed successfully`);
    });

    this.worker.on('failed', (job, error) => {
      this.logger.error(
        `Job ${job?.id ?? 'unknown'} failed (attempt ${job?.attemptsMade ?? 0}): ${error.message}`,
      );
    });

    this.worker.on('error', (error) => {
      this.logger.error(`Worker error: ${error.message}`);
    });

    this.logger.log(
      `Notification worker listening on queue "${this.config.QUEUE_NAME}" (concurrency=${this.config.WORKER_CONCURRENCY}, limiter=${this.config.WORKER_RATE_LIMIT_MAX}/${this.config.WORKER_RATE_LIMIT_DURATION_MS}ms)`,
    );
  }

  async processMessage(messageId: string, attemptsMade: number, maxAttempts: number): Promise<void> {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
    });

    if (!message) {
      throw new UnrecoverableError(`Message ${messageId} not found in database`);
    }

    if (
      message.status === MessageStatus.SENT ||
      message.status === MessageStatus.DELIVERED ||
      message.status === MessageStatus.READ
    ) {
      this.logger.debug(`Message ${messageId} already processed (${message.status}); skipping`);
      return;
    }

    const currentAttempt = attemptsMade + 1;

    await this.prisma.message.update({
      where: { id: messageId },
      data: {
        status: MessageStatus.PROCESSING,
        attempts: currentAttempt,
      },
    });

    const formattedText = formatNotificationText(message.title, message.content, message.priority);

    try {
      const result = await this.messagingProvider.sendText({
        recipient: this.config.WHATSAPP_RECIPIENT_NUMBER,
        text: formattedText,
        messageId: message.id,
      });

      await this.prisma.message.update({
        where: { id: messageId },
        data: {
          status: MessageStatus.SENT,
          provider: result.provider,
          providerMessageId: result.providerMessageId,
          sentAt: new Date(),
          lastError: null,
        },
      });
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isNonRetryable = error instanceof ProviderError && !error.retryable;
      const isFinalAttempt = currentAttempt >= maxAttempts;

      await this.prisma.message.update({
        where: { id: messageId },
        data: {
          status: isNonRetryable || isFinalAttempt ? MessageStatus.FAILED : MessageStatus.QUEUED,
          lastError: errorMessage.slice(0, 1000),
        },
      });

      if (isNonRetryable) {
        throw new UnrecoverableError(errorMessage);
      }

      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
