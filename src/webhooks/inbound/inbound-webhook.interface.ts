import type { IncomingHttpHeaders } from 'node:http';
import type { PriorityInput } from '../../messages/messages.dto.js';

export const INBOUND_WEBHOOK_ADAPTERS = Symbol('INBOUND_WEBHOOK_ADAPTERS');

export interface InboundWebhookContext {
  headers: IncomingHttpHeaders;
  rawBody: Buffer;
  body: unknown;
}

export interface InboundWebhookNotification {
  title: string;
  message: string;
  priority: PriorityInput;
  eventType: string;
  externalEventId: string;
}

export interface InboundWebhookAdapter {
  readonly source: string;
  parseAndValidate(ctx: InboundWebhookContext): InboundWebhookNotification;
}
