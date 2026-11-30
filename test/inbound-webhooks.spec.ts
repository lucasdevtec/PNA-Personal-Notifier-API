import { createHmac } from 'node:crypto';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../src/config/env.js';
import type { MessagesService } from '../src/messages/messages.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { ExampleWebhookAdapter } from '../src/webhooks/inbound/example.adapter.js';
import { InboundWebhooksService } from '../src/webhooks/inbound/inbound-webhooks.service.js';

const SECRET = 'whsec_example_secret_for_unit_tests';

const inboundConfig = {
  EXAMPLE_WEBHOOK_SECRET: SECRET,
  INBOUND_WEBHOOK_MAX_SKEW_SECONDS: 300,
} as AppEnv;

function signExampleRequest(body: unknown, event: string, timestamp?: number) {
  const ts = String(timestamp ?? Math.floor(Date.now() / 1000));
  const rawBody = Buffer.from(JSON.stringify(body), 'utf8');
  const signature = createHmac('sha256', SECRET)
    .update(`${ts}.${rawBody.toString('utf8')}`)
    .digest('hex');

  return {
    rawBody,
    body,
    headers: {
      'x-webhook-event': event,
      'x-webhook-timestamp': ts,
      'x-webhook-signature': `sha256=${signature}`,
    },
  };
}

describe('Inbound Webhooks & Example Adapter', () => {
  it('rejects invalid HMAC signature and expired timestamps', () => {
    const adapter = new ExampleWebhookAdapter(inboundConfig);
    const req = signExampleRequest({ event: 'webhook_test' }, 'webhook_test');

    expect(() =>
      adapter.parseAndValidate({
        ...req,
        headers: { ...req.headers, 'x-webhook-signature': 'sha256=deadbeef' },
      }),
    ).toThrow(UnauthorizedException);

    const expired = signExampleRequest(
      { event: 'webhook_test' },
      'webhook_test',
      Math.floor(Date.now() / 1000) - 600,
    );
    expect(() => adapter.parseAndValidate(expired)).toThrow(UnauthorizedException);
  });

  it('parses alert events and maps severity to priority', () => {
    const adapter = new ExampleWebhookAdapter(inboundConfig);
    const payload = {
      event: 'alert',
      service: 'Backup Runner',
      title: 'Disk usage above 90%',
      summary: 'Volume /mnt/data reached 92% capacity.',
      severity: 'high',
      url: 'https://status.example.com/alerts/123',
    };

    const parsed = adapter.parseAndValidate(signExampleRequest(payload, 'alert'));
    expect(parsed.title).toBe('[Backup Runner] Disk usage above 90%');
    expect(parsed.priority).toBe('high');
    expect(parsed.message).toContain('Volume /mnt/data reached 92% capacity.');
    expect(parsed.message).toContain('Link: https://status.example.com/alerts/123');
  });

  it('parses webhook_test events', () => {
    const adapter = new ExampleWebhookAdapter(inboundConfig);
    const parsed = adapter.parseAndValidate(
      signExampleRequest({ event: 'webhook_test', service: 'Monitor' }, 'webhook_test'),
    );

    expect(parsed.title).toBe('[Monitor] Webhook test');
    expect(parsed.eventType).toBe('webhook_test');
    expect(parsed.priority).toBe('normal');
  });

  it('routes case-insensitively, enqueues message and deduplicates retries', async () => {
    const adapter = new ExampleWebhookAdapter(inboundConfig);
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
    } as unknown as PrismaService;

    const messagesService = {
      createMessage: vi.fn().mockResolvedValue({
        id: 'msg-100',
        status: 'QUEUED',
      }),
    } as unknown as MessagesService;

    const service = new InboundWebhooksService([adapter], prisma, messagesService);
    const signed = signExampleRequest({ event: 'webhook_test' }, 'webhook_test');

    const first = await service.handleInbound('Example', 'app-1', signed);
    expect(first).toEqual({
      accepted: true,
      duplicate: false,
      source: 'example',
      eventType: 'webhook_test',
      messageId: 'msg-100',
      status: 'QUEUED',
    });
    expect(messagesService.createMessage).toHaveBeenCalledTimes(1);

    const duplicate = await service.handleInbound('example', 'app-1', signed);
    expect(duplicate).toEqual({
      accepted: true,
      duplicate: true,
      source: 'example',
      eventType: 'webhook_test',
    });
    expect(messagesService.createMessage).toHaveBeenCalledTimes(1);

    await expect(service.handleInbound('unknown-source', 'app-1', signed)).rejects.toThrow(
      NotFoundException,
    );
  });
});
