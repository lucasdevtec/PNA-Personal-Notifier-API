import { MessagePriority, MessageStatus } from '@prisma/client';
import { UnrecoverableError } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../src/config/env.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import {
  type MessagingProvider,
  ProviderError,
} from '../src/providers/messaging-provider.interface.js';
import { NotificationWorkerService } from '../src/queue/notification.worker.js';
import { mapPriorityToBullMq } from '../src/queue/queue.constants.js';

const workerConfig = {
  WHATSAPP_RECIPIENT_NUMBER: '5511999999999',
  QUEUE_NAME: 'notifications',
  QUEUE_MAX_ATTEMPTS: 5,
  WORKER_CONCURRENCY: 1,
  WORKER_RATE_LIMIT_MAX: 1,
  WORKER_RATE_LIMIT_DURATION_MS: 1500,
} as AppEnv;

describe('NotificationWorkerService', () => {
  it('orders BullMQ priorities so HIGH < NORMAL < LOW', () => {
    expect(mapPriorityToBullMq(MessagePriority.HIGH)).toBeLessThan(
      mapPriorityToBullMq(MessagePriority.NORMAL),
    );
    expect(mapPriorityToBullMq(MessagePriority.NORMAL)).toBeLessThan(
      mapPriorityToBullMq(MessagePriority.LOW),
    );
  });

  it('sends notification to configured single recipient and marks SENT', async () => {
    const prisma = {
      message: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'msg-1',
          title: 'Homelab',
          content: 'Nextcloud offline',
          priority: MessagePriority.HIGH,
          status: MessageStatus.QUEUED,
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const provider: MessagingProvider = {
      name: 'evolution',
      sendText: vi.fn().mockResolvedValue({
        provider: 'evolution',
        providerMessageId: 'evo-123',
        status: 'SENT',
      }),
      getConnectionStatus: vi.fn(),
      reconnect: vi.fn(),
    };

    const worker = new NotificationWorkerService(workerConfig, prisma, provider);
    await worker.processMessage('msg-1', 0, 5);

    expect(provider.sendText).toHaveBeenCalledWith({
      recipient: '5511999999999',
      text: '*[HIGH] Homelab*\n\nNextcloud offline',
      messageId: 'msg-1',
    });

    expect(prisma.message.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'msg-1' },
      data: {
        status: MessageStatus.PROCESSING,
        attempts: 1,
      },
    });

    expect(prisma.message.update).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: 'msg-1' },
        data: expect.objectContaining({
          status: MessageStatus.SENT,
          provider: 'evolution',
          providerMessageId: 'evo-123',
          lastError: null,
        }),
      }),
    );
  });

  it('requeues on retryable provider failure before final attempt', async () => {
    const prisma = {
      message: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'msg-2',
          title: 'Backup',
          content: 'Completed',
          priority: MessagePriority.NORMAL,
          status: MessageStatus.QUEUED,
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const provider: MessagingProvider = {
      name: 'evolution',
      sendText: vi
        .fn()
        .mockRejectedValue(
          new ProviderError('Temporary 503', { provider: 'evolution', retryable: true, statusCode: 503 }),
        ),
      getConnectionStatus: vi.fn(),
      reconnect: vi.fn(),
    };

    const worker = new NotificationWorkerService(workerConfig, prisma, provider);
    await expect(worker.processMessage('msg-2', 1, 5)).rejects.toThrow('Temporary 503');

    expect(prisma.message.update).toHaveBeenLastCalledWith({
      where: { id: 'msg-2' },
      data: {
        status: MessageStatus.QUEUED,
        lastError: 'Temporary 503',
      },
    });
  });

  it('marks FAILED and throws UnrecoverableError on non-retryable provider failure', async () => {
    const prisma = {
      message: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'msg-3',
          title: 'Backup',
          content: 'Completed',
          priority: MessagePriority.LOW,
          status: MessageStatus.QUEUED,
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const provider: MessagingProvider = {
      name: 'evolution',
      sendText: vi
        .fn()
        .mockRejectedValue(
          new ProviderError('Invalid API key', { provider: 'evolution', retryable: false, statusCode: 401 }),
        ),
      getConnectionStatus: vi.fn(),
      reconnect: vi.fn(),
    };

    const worker = new NotificationWorkerService(workerConfig, prisma, provider);
    await expect(worker.processMessage('msg-3', 0, 5)).rejects.toBeInstanceOf(UnrecoverableError);

    expect(prisma.message.update).toHaveBeenLastCalledWith({
      where: { id: 'msg-3' },
      data: {
        status: MessageStatus.FAILED,
        lastError: 'Invalid API key',
      },
    });
  });
});
