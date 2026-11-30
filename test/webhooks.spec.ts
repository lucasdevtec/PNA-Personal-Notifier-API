import { UnauthorizedException } from '@nestjs/common';
import { MessageStatus, Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../src/config/env.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import {
  mapEvolutionStatus,
  shouldTransitionStatus,
  WebhooksService,
} from '../src/webhooks/webhooks.service.js';

const webhookConfig = {
  EVOLUTION_WEBHOOK_SECRET: 'webhook-secret-token-for-testing',
} as AppEnv;

describe('WebhooksService', () => {
  it('validates webhook secret strictly', () => {
    const service = new WebhooksService({} as PrismaService, webhookConfig);

    expect(() => service.verifyEvolutionSecret(undefined)).toThrow(UnauthorizedException);
    expect(() => service.verifyEvolutionSecret('wrong-secret')).toThrow(UnauthorizedException);
    expect(() => service.verifyEvolutionSecret('webhook-secret-token-for-testing')).not.toThrow();
  });

  it('maps Evolution statuses and prevents status regression', () => {
    expect(mapEvolutionStatus('DELIVERY_ACK')).toBe(MessageStatus.DELIVERED);
    expect(mapEvolutionStatus('READ')).toBe(MessageStatus.READ);
    expect(mapEvolutionStatus(3)).toBe(MessageStatus.DELIVERED);

    expect(shouldTransitionStatus(MessageStatus.SENT, MessageStatus.DELIVERED)).toBe(true);
    expect(shouldTransitionStatus(MessageStatus.READ, MessageStatus.DELIVERED)).toBe(false);
    expect(shouldTransitionStatus(MessageStatus.DELIVERED, MessageStatus.SENT)).toBe(false);
  });

  it('updates message status and ignores duplicate events idempotently', async () => {
    const uniqueError = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '6.19.3',
    });

    const prisma = {
      webhookEvent: {
        create: vi
          .fn()
          .mockResolvedValueOnce({ id: 'evt-1' })
          .mockRejectedValueOnce(uniqueError),
      },
      message: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'msg-1',
          status: MessageStatus.SENT,
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const service = new WebhooksService(prisma, webhookConfig);
    const payload = {
      event: 'messages.update',
      instance: 'personal-notify-sender',
      data: {
        key: { id: 'evo-msg-1' },
        status: 'DELIVERY_ACK',
      },
    };

    const first = await service.handleEvolutionWebhook(payload);
    expect(first).toEqual({
      accepted: true,
      duplicate: false,
      eventType: 'messages.update',
      updatedMessageId: 'msg-1',
      newStatus: MessageStatus.DELIVERED,
    });
    expect(prisma.message.update).toHaveBeenCalledTimes(1);

    const second = await service.handleEvolutionWebhook(payload);
    expect(second).toEqual({
      accepted: true,
      duplicate: true,
      eventType: 'messages.update',
    });
    expect(prisma.message.update).toHaveBeenCalledTimes(1);
  });
});
