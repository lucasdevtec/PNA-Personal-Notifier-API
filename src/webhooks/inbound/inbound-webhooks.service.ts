import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MessagesService } from '../../messages/messages.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  INBOUND_WEBHOOK_ADAPTERS,
  type InboundWebhookAdapter,
  type InboundWebhookContext,
} from './inbound-webhook.interface.js';

export interface InboundWebhookResult {
  accepted: boolean;
  duplicate: boolean;
  source: string;
  eventType: string;
  messageId?: string;
  status?: string;
}

@Injectable()
export class InboundWebhooksService {
  private readonly logger = new Logger(InboundWebhooksService.name);
  private readonly adapters: Map<string, InboundWebhookAdapter>;

  constructor(
    @Inject(INBOUND_WEBHOOK_ADAPTERS) adapters: InboundWebhookAdapter[],
    private readonly prisma: PrismaService,
    private readonly messagesService: MessagesService,
  ) {
    this.adapters = new Map(adapters.map((adapter) => [adapter.source.toLowerCase(), adapter]));
  }

  async handleInbound(
    source: string,
    applicationId: string,
    ctx: InboundWebhookContext,
  ): Promise<InboundWebhookResult> {
    const adapter = this.adapters.get(source.trim().toLowerCase());
    if (!adapter) {
      throw new NotFoundException(`Inbound webhook source "${source}" is not supported`);
    }

    const parsed = adapter.parseAndValidate(ctx);
    const providerKey = `inbound:${adapter.source}`;

    try {
      await this.prisma.webhookEvent.create({
        data: {
          provider: providerKey,
          externalEventId: parsed.externalEventId,
          eventType: parsed.eventType,
          payload: (ctx.body ?? {}) as Prisma.InputJsonValue,
        },
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        this.logger.debug(
          `Ignoring duplicate inbound webhook (${providerKey}): ${parsed.externalEventId}`,
        );
        return {
          accepted: true,
          duplicate: true,
          source: adapter.source,
          eventType: parsed.eventType,
        };
      }
      throw error;
    }

    const message = await this.messagesService.createMessage(applicationId, {
      title: parsed.title,
      message: parsed.message,
      priority: parsed.priority,
    });

    return {
      accepted: true,
      duplicate: false,
      source: adapter.source,
      eventType: parsed.eventType,
      messageId: message.id,
      status: message.status,
    };
  }
}
