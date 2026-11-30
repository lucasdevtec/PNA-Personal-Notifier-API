import 'reflect-metadata';
import { NotFoundException, ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import { MessagePriority, MessageStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../src/config/env.js';
import { CreateMessageDto } from '../src/messages/messages.dto.js';
import { MessagesService } from '../src/messages/messages.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import type { QueueProducerService } from '../src/queue/queue.producer.js';

const baseConfig = {
  QUEUE_MAX_ATTEMPTS: 5,
  MESSAGING_PROVIDER: 'evolution',
} as AppEnv;

describe('MessagesService & DTO Validation', () => {
  it('rejects client payload attempting to specify a custom recipient', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });

    await expect(
      pipe.transform(
        {
          title: 'Homelab',
          message: 'Nextcloud down',
          priority: 'high',
          recipient: '5511888888888',
        },
        { type: 'body', metatype: CreateMessageDto },
      ),
    ).rejects.toThrow();
  });

  it('creates a message and enqueues it with mapped priority', async () => {
    const createdRecord = {
      id: '11111111-1111-1111-1111-111111111111',
      applicationId: 'app-1',
      title: 'Homelab',
      content: 'Nextcloud is offline',
      priority: MessagePriority.HIGH,
      status: MessageStatus.QUEUED,
      attempts: 0,
      maxAttempts: 5,
      provider: 'evolution',
      providerMessageId: null,
      lastError: null,
      createdAt: new Date('2026-11-30T10:00:00Z'),
      sentAt: null,
      deliveredAt: null,
      readAt: null,
      updatedAt: new Date('2026-11-30T10:00:00Z'),
      application: { id: 'app-1', name: 'homelab' },
    };

    const prisma = {
      message: {
        create: vi.fn().mockResolvedValue(createdRecord),
        update: vi.fn(),
      },
    } as unknown as PrismaService;

    const queueProducer = {
      enqueueMessage: vi.fn().mockResolvedValue(undefined),
    } as unknown as QueueProducerService;

    const service = new MessagesService(prisma, queueProducer, baseConfig);
    const result = await service.createMessage('app-1', {
      title: 'Homelab',
      message: 'Nextcloud is offline',
      priority: 'high',
    });

    expect(result.id).toBe(createdRecord.id);
    expect(result.priority).toBe('high');
    expect(result.status).toBe(MessageStatus.QUEUED);
    expect(queueProducer.enqueueMessage).toHaveBeenCalledWith(
      createdRecord.id,
      MessagePriority.HIGH,
    );
  });

  it('marks message FAILED and throws 503 if queue enqueue fails', async () => {
    const prisma = {
      message: {
        create: vi.fn().mockResolvedValue({
          id: '22222222-2222-2222-2222-222222222222',
          applicationId: 'app-1',
          title: 'Alert',
          content: 'Disk 95%',
          priority: MessagePriority.NORMAL,
          status: MessageStatus.QUEUED,
          attempts: 0,
          maxAttempts: 5,
          provider: 'evolution',
          providerMessageId: null,
          lastError: null,
          createdAt: new Date(),
          sentAt: null,
          deliveredAt: null,
          readAt: null,
          updatedAt: new Date(),
          application: { id: 'app-1', name: 'homelab' },
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const queueProducer = {
      enqueueMessage: vi.fn().mockRejectedValue(new Error('Valkey unreachable')),
    } as unknown as QueueProducerService;

    const service = new MessagesService(prisma, queueProducer, baseConfig);

    await expect(
      service.createMessage('app-1', {
        title: 'Alert',
        message: 'Disk 95%',
        priority: 'normal',
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    expect(prisma.message.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: '22222222-2222-2222-2222-222222222222' },
        data: expect.objectContaining({
          status: MessageStatus.FAILED,
        }),
      }),
    );
  });

  it('restricts history queries to the authenticated application', async () => {
    const prisma = {
      message: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const queueProducer = {} as QueueProducerService;
    const service = new MessagesService(prisma, queueProducer, baseConfig);

    await expect(
      service.getMessageById(
        {
          type: 'application',
          applicationId: 'app-1',
          applicationName: 'homelab',
          apiKeyId: 'key-1',
          rateLimitPerMinute: 30,
        },
        '33333333-3333-3333-3333-333333333333',
      ),
    ).rejects.toThrow(NotFoundException);

    expect(prisma.message.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: '33333333-3333-3333-3333-333333333333',
          applicationId: 'app-1',
        },
      }),
    );
  });
});
