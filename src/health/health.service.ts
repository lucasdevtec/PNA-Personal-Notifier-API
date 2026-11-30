import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  MESSAGING_PROVIDER,
  type MessagingProvider,
  type ProviderConnectionStatus,
} from '../providers/messaging-provider.interface.js';
import { QueueProducerService } from '../queue/queue.producer.js';

export interface AppHealthResult {
  status: 'ok' | 'degraded';
  timestamp: string;
  checks: {
    database: 'up' | 'down';
    valkey: 'up' | 'down';
  };
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueProducer: QueueProducerService,
    @Inject(MESSAGING_PROVIDER) private readonly messagingProvider: MessagingProvider,
  ) {}

  async checkAppHealth(): Promise<AppHealthResult> {
    const [dbHealthy, valkeyHealthy] = await Promise.all([
      this.checkDatabase(),
      this.queueProducer.ping(),
    ]);

    return {
      status: dbHealthy && valkeyHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      checks: {
        database: dbHealthy ? 'up' : 'down',
        valkey: valkeyHealthy ? 'up' : 'down',
      },
    };
  }

  async checkWhatsAppHealth(): Promise<ProviderConnectionStatus & { timestamp: string }> {
    const status = await this.messagingProvider.getConnectionStatus();
    return {
      ...status,
      timestamp: new Date().toISOString(),
    };
  }

  private async checkDatabase(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
