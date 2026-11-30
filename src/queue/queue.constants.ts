import { MessagePriority } from '@prisma/client';
import type { ConnectionOptions } from 'bullmq';
import type { AppEnv } from '../config/env.js';

export interface NotificationJobData {
  messageId: string;
}

export function buildValkeyConnectionOptions(config: AppEnv): ConnectionOptions {
  return {
    host: config.VALKEY_HOST,
    port: config.VALKEY_PORT,
    password: config.VALKEY_PASSWORD || undefined,
    db: config.VALKEY_DB,
    maxRetriesPerRequest: null,
  };
}

export function mapPriorityToBullMq(priority: MessagePriority): number {
  switch (priority) {
    case MessagePriority.HIGH:
      return 1;
    case MessagePriority.NORMAL:
      return 5;
    case MessagePriority.LOW:
      return 10;
  }
}

export function formatNotificationText(title: string, content: string, priority: MessagePriority): string {
  const header = priority === MessagePriority.HIGH ? `*[HIGH] ${title}*` : `*${title}*`;
  return `${header}\n\n${content}`;
}
