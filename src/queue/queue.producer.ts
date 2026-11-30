import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { MessagePriority } from '@prisma/client';
import { Queue } from 'bullmq';
import { APP_CONFIG, type AppEnv } from '../config/env.js';
import {
  buildValkeyConnectionOptions,
  mapPriorityToBullMq,
  type NotificationJobData,
} from './queue.constants.js';

@Injectable()
export class QueueProducerService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueProducerService.name);
  private readonly queue: Queue<NotificationJobData>;

  constructor(@Inject(APP_CONFIG) config: AppEnv) {
    this.queue = new Queue<NotificationJobData>(config.QUEUE_NAME, {
      connection: buildValkeyConnectionOptions(config),
      defaultJobOptions: {
        attempts: config.QUEUE_MAX_ATTEMPTS,
        backoff: {
          type: 'exponential',
          delay: config.QUEUE_BACKOFF_DELAY_MS,
        },
        removeOnComplete: {
          count: 1000,
          age: 86_400,
        },
        removeOnFail: {
          count: 2000,
          age: 604_800,
        },
      },
    });
  }

  async enqueueMessage(messageId: string, priority: MessagePriority): Promise<void> {
    await this.queue.add(
      'send-notification',
      { messageId },
      {
        jobId: messageId,
        priority: mapPriorityToBullMq(priority),
      },
    );

    this.logger.debug(`Enqueued message ${messageId} with priority ${priority}`);
  }

  async ping(): Promise<boolean> {
    try {
      await this.queue.getJobCounts('waiting');
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
  }
}
