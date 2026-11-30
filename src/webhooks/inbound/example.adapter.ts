import { createHash, createHmac } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { safeCompareSecret } from '../../auth/api-key.crypto.js';
import { APP_CONFIG, type AppEnv } from '../../config/env.js';
import type { PriorityInput } from '../../messages/messages.dto.js';
import type {
  InboundWebhookAdapter,
  InboundWebhookContext,
  InboundWebhookNotification,
} from './inbound-webhook.interface.js';

interface ExampleWebhookPayload {
  event?: string;
  timestamp?: string;
  service?: string;
  title?: string;
  summary?: string;
  severity?: string;
  url?: string;
}

function getHeader(headers: InboundWebhookContext['headers'], name: string): string | undefined {
  const value = headers[name.toLowerCase()];
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (Array.isArray(value) && value[0]?.trim()) {
    return value[0].trim();
  }
  return undefined;
}

function mapSeverityToPriority(severity: string | undefined): PriorityInput {
  switch ((severity ?? '').trim().toLowerCase()) {
    case 'high':
    case 'critical':
    case 'urgent':
      return 'high';
    case 'low':
      return 'low';
    default:
      return 'normal';
  }
}

/**
 * Reference inbound webhook adapter demonstrating:
 * - Timestamp anti-replay check (X-Webhook-Timestamp)
 * - HMAC-SHA256 verification over `${timestamp}.${rawBody}` (X-Webhook-Signature: sha256=<hex>)
 * - Mapping external webhook events into PNA notifications
 *
 * Copy this file and register your own adapter in WebhooksModule to integrate custom services.
 */
@Injectable()
export class ExampleWebhookAdapter implements InboundWebhookAdapter {
  public readonly source = 'example';

  constructor(@Inject(APP_CONFIG) private readonly config: AppEnv) {}

  parseAndValidate(ctx: InboundWebhookContext): InboundWebhookNotification {
    const secret = this.config.EXAMPLE_WEBHOOK_SECRET;
    if (!secret) {
      throw new ServiceUnavailableException(
        'Example webhook secret is not configured on this server',
      );
    }

    const timestampHeader = getHeader(ctx.headers, 'x-webhook-timestamp');
    const signatureHeader = getHeader(ctx.headers, 'x-webhook-signature');
    const eventHeader = getHeader(ctx.headers, 'x-webhook-event');

    if (!timestampHeader || !signatureHeader) {
      throw new UnauthorizedException(
        'Missing X-Webhook-Timestamp or X-Webhook-Signature header',
      );
    }

    const timestampSeconds = Number(timestampHeader);
    if (!Number.isInteger(timestampSeconds) || timestampSeconds <= 0) {
      throw new UnauthorizedException('Invalid X-Webhook-Timestamp header');
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSeconds - timestampSeconds) > this.config.INBOUND_WEBHOOK_MAX_SKEW_SECONDS) {
      throw new UnauthorizedException('Webhook timestamp is outside the allowed window');
    }

    if (!signatureHeader.startsWith('sha256=')) {
      throw new UnauthorizedException('Invalid X-Webhook-Signature format');
    }

    const providedSignature = signatureHeader.slice('sha256='.length);
    const signedPayload = `${timestampHeader}.${ctx.rawBody.toString('utf8')}`;
    const expectedSignature = createHmac('sha256', secret).update(signedPayload).digest('hex');

    if (!safeCompareSecret(providedSignature, expectedSignature)) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    const payload = (ctx.body ?? {}) as ExampleWebhookPayload;
    const eventType = (eventHeader ?? payload.event ?? '').trim().toLowerCase();

    if (!eventType) {
      throw new BadRequestException('Missing webhook event type');
    }

    const bodyDigest = createHash('sha256').update(ctx.rawBody).digest('hex').slice(0, 32);
    const externalEventId = `${eventType}:${timestampHeader}:${bodyDigest}`;
    const serviceName = payload.service?.trim() || 'Example Service';

    if (eventType === 'webhook_test') {
      return {
        title: `[${serviceName}] Webhook test`,
        message: `Inbound webhook connected successfully.\nTimestamp: ${payload.timestamp ?? new Date(timestampSeconds * 1000).toISOString()}`,
        priority: 'normal',
        eventType,
        externalEventId,
      };
    }

    if (eventType === 'alert' || eventType === 'info') {
      const title = `[${serviceName}] ${payload.title?.trim() || eventType}`.slice(0, 160);
      const lines: string[] = [];
      if (payload.summary?.trim()) {
        lines.push(payload.summary.trim());
      }
      if (payload.url?.trim()) {
        lines.push(`\nLink: ${payload.url.trim()}`);
      }

      return {
        title,
        message: lines.join('\n') || `Event "${eventType}" received from ${serviceName}.`,
        priority: mapSeverityToPriority(payload.severity),
        eventType,
        externalEventId,
      };
    }

    throw new BadRequestException(`Unsupported example webhook event: ${eventType}`);
  }
}
