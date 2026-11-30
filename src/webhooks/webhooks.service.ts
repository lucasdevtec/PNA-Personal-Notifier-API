import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { MessageStatus, Prisma } from '@prisma/client';
import { safeCompareSecret } from '../auth/api-key.crypto.js';
import { APP_CONFIG, type AppEnv } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface EvolutionWebhookPayload {
  event?: string;
  instance?: string;
  date_time?: string;
  data?: {
    key?: {
      id?: string;
      remoteJid?: string;
      fromMe?: boolean;
    };
    keyId?: string;
    messageId?: string;
    id?: string;
    status?: string | number;
    state?: string;
    update?: {
      status?: string | number;
    };
  };
}

export interface WebhookProcessResult {
  accepted: boolean;
  duplicate: boolean;
  eventType: string;
  updatedMessageId?: string;
  newStatus?: MessageStatus;
}

const STATUS_RANK: Record<MessageStatus, number> = {
  QUEUED: 1,
  PROCESSING: 2,
  SENT: 3,
  DELIVERED: 4,
  READ: 5,
  FAILED: 0,
};

export function mapEvolutionStatus(rawStatus: string | number | undefined): MessageStatus | null {
  if (rawStatus === undefined || rawStatus === null) {
    return null;
  }

  if (typeof rawStatus === 'number') {
    switch (rawStatus) {
      case 0:
        return MessageStatus.FAILED;
      case 2:
        return MessageStatus.SENT;
      case 3:
        return MessageStatus.DELIVERED;
      case 4:
      case 5:
        return MessageStatus.READ;
      default:
        return null;
    }
  }

  const normalized = rawStatus.trim().toUpperCase();
  switch (normalized) {
    case 'SERVER_ACK':
    case 'SENT':
      return MessageStatus.SENT;
    case 'DELIVERY_ACK':
    case 'DELIVERED':
      return MessageStatus.DELIVERED;
    case 'READ':
    case 'PLAYED':
      return MessageStatus.READ;
    case 'ERROR':
    case 'FAILED':
      return MessageStatus.FAILED;
    default:
      return null;
  }
}

export function shouldTransitionStatus(current: MessageStatus, next: MessageStatus): boolean {
  if (current === next) return false;
  if (next === MessageStatus.FAILED) {
    return current !== MessageStatus.DELIVERED && current !== MessageStatus.READ;
  }
  return STATUS_RANK[next] > STATUS_RANK[current];
}

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppEnv,
  ) {}

  verifyEvolutionSecret(providedSecret: string | undefined): void {
    if (!providedSecret || !safeCompareSecret(providedSecret, this.config.EVOLUTION_WEBHOOK_SECRET)) {
      throw new UnauthorizedException('Invalid webhook secret');
    }
  }

  async handleEvolutionWebhook(payload: EvolutionWebhookPayload): Promise<WebhookProcessResult> {
    const eventType = (payload.event ?? 'unknown').toLowerCase();
    const providerMessageId =
      payload.data?.key?.id ??
      payload.data?.keyId ??
      payload.data?.messageId ??
      payload.data?.id ??
      null;
    const rawStatus = payload.data?.status ?? payload.data?.update?.status;
    const mappedStatus = mapEvolutionStatus(rawStatus);

    const externalEventId = this.buildExternalEventId(
      eventType,
      providerMessageId,
      mappedStatus,
      payload,
    );

    try {
      await this.prisma.webhookEvent.create({
        data: {
          provider: 'evolution',
          externalEventId,
          eventType,
          providerMessageId,
          payload: payload as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        this.logger.debug(`Ignoring duplicate Evolution webhook event: ${externalEventId}`);
        return {
          accepted: true,
          duplicate: true,
          eventType,
        };
      }
      throw error;
    }

    if (eventType === 'connection.update') {
      const state = payload.data?.state ?? 'unknown';
      this.logger.log(
        `Evolution connection update for instance "${payload.instance ?? 'unknown'}": state=${state}`,
      );
      return {
        accepted: true,
        duplicate: false,
        eventType,
      };
    }

    if (
      (eventType === 'messages.update' || eventType === 'message.update') &&
      providerMessageId &&
      mappedStatus
    ) {
      const message = await this.prisma.message.findFirst({
        where: { providerMessageId },
        select: { id: true, status: true },
      });

      if (!message) {
        this.logger.debug(
          `Webhook status update for unknown providerMessageId=${providerMessageId}; ignored`,
        );
        return {
          accepted: true,
          duplicate: false,
          eventType,
        };
      }

      if (!shouldTransitionStatus(message.status, mappedStatus)) {
        return {
          accepted: true,
          duplicate: false,
          eventType,
          updatedMessageId: message.id,
          newStatus: message.status,
        };
      }

      const now = new Date();
      await this.prisma.message.update({
        where: { id: message.id },
        data: {
          status: mappedStatus,
          ...(mappedStatus === MessageStatus.SENT ? { sentAt: now } : {}),
          ...(mappedStatus === MessageStatus.DELIVERED ? { deliveredAt: now } : {}),
          ...(mappedStatus === MessageStatus.READ ? { readAt: now } : {}),
        },
      });

      this.logger.log(`Updated message ${message.id} status: ${message.status} -> ${mappedStatus}`);

      return {
        accepted: true,
        duplicate: false,
        eventType,
        updatedMessageId: message.id,
        newStatus: mappedStatus,
      };
    }

    return {
      accepted: true,
      duplicate: false,
      eventType,
    };
  }

  private buildExternalEventId(
    eventType: string,
    providerMessageId: string | null,
    mappedStatus: MessageStatus | null,
    payload: EvolutionWebhookPayload,
  ): string {
    if (providerMessageId && mappedStatus) {
      return `${eventType}:${providerMessageId}:${mappedStatus}`;
    }

    const digest = createHash('sha256')
      .update(
        JSON.stringify({
          eventType,
          instance: payload.instance ?? null,
          dateTime: payload.date_time ?? null,
          providerMessageId,
          state: payload.data?.state ?? null,
          status: payload.data?.status ?? payload.data?.update?.status ?? null,
        }),
      )
      .digest('hex')
      .slice(0, 32);

    return `${eventType}:${digest}`;
  }
}
