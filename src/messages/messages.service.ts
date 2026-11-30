import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MessagePriority, MessageStatus, type Prisma } from '@prisma/client';
import type { AuthContext } from '../auth/auth.types.js';
import { APP_CONFIG, type AppEnv } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueProducerService } from '../queue/queue.producer.js';
import type { CreateMessageDto, ListMessagesQueryDto, PriorityInput } from './messages.dto.js';

function toPrismaPriority(priority: PriorityInput): MessagePriority {
  switch (priority) {
    case 'high':
      return MessagePriority.HIGH;
    case 'low':
      return MessagePriority.LOW;
    case 'normal':
    default:
      return MessagePriority.NORMAL;
  }
}

function fromPrismaPriority(priority: MessagePriority): PriorityInput {
  switch (priority) {
    case MessagePriority.HIGH:
      return 'high';
    case MessagePriority.LOW:
      return 'low';
    case MessagePriority.NORMAL:
      return 'normal';
  }
}

const MESSAGE_SELECT = {
  id: true,
  applicationId: true,
  title: true,
  content: true,
  priority: true,
  status: true,
  attempts: true,
  maxAttempts: true,
  provider: true,
  providerMessageId: true,
  lastError: true,
  createdAt: true,
  sentAt: true,
  deliveredAt: true,
  readAt: true,
  updatedAt: true,
  application: {
    select: {
      id: true,
      name: true,
    },
  },
} satisfies Prisma.MessageSelect;

type SelectedMessage = Prisma.MessageGetPayload<{ select: typeof MESSAGE_SELECT }>;

function serializeMessage(msg: SelectedMessage) {
  return {
    id: msg.id,
    application: msg.application,
    title: msg.title,
    message: msg.content,
    priority: fromPrismaPriority(msg.priority),
    status: msg.status,
    attempts: msg.attempts,
    maxAttempts: msg.maxAttempts,
    provider: msg.provider,
    providerMessageId: msg.providerMessageId,
    lastError: msg.lastError,
    createdAt: msg.createdAt,
    sentAt: msg.sentAt,
    deliveredAt: msg.deliveredAt,
    readAt: msg.readAt,
    updatedAt: msg.updatedAt,
  };
}

@Injectable()
export class MessagesService {
  private readonly logger = new Logger(MessagesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queueProducer: QueueProducerService,
    @Inject(APP_CONFIG) private readonly config: AppEnv,
  ) {}

  async createMessage(applicationId: string, dto: CreateMessageDto) {
    const priority = toPrismaPriority(dto.priority ?? 'normal');

    const created = await this.prisma.message.create({
      data: {
        applicationId,
        title: dto.title.trim(),
        content: dto.message.trim(),
        priority,
        status: MessageStatus.QUEUED,
        maxAttempts: this.config.QUEUE_MAX_ATTEMPTS,
        provider: this.config.MESSAGING_PROVIDER,
      },
      select: MESSAGE_SELECT,
    });

    try {
      await this.queueProducer.enqueueMessage(created.id, created.priority);
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to enqueue message ${created.id}: ${errorMessage}`);

      await this.prisma.message.update({
        where: { id: created.id },
        data: {
          status: MessageStatus.FAILED,
          lastError: `Failed to enqueue job: ${errorMessage}`.slice(0, 1000),
        },
      });

      throw new ServiceUnavailableException('Notification queue is temporarily unavailable');
    }

    return serializeMessage(created);
  }

  async listMessages(authContext: AuthContext, query: ListMessagesQueryDto) {
    const where: Prisma.MessageWhereInput = {};

    if (authContext.type === 'application') {
      where.applicationId = authContext.applicationId;
    } else if (query.applicationId) {
      where.applicationId = query.applicationId;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.priority) {
      where.priority = toPrismaPriority(query.priority);
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.prisma.message.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: MESSAGE_SELECT,
      }),
      this.prisma.message.count({ where }),
    ]);

    return {
      items: items.map(serializeMessage),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getMessageById(authContext: AuthContext, id: string) {
    const where: Prisma.MessageWhereInput = { id };

    if (authContext.type === 'application') {
      where.applicationId = authContext.applicationId;
    }

    const message = await this.prisma.message.findFirst({
      where,
      select: MESSAGE_SELECT,
    });

    if (!message) {
      throw new NotFoundException(`Message ${id} not found`);
    }

    return serializeMessage(message);
  }
}
