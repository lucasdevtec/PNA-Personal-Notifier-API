import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProvidersModule } from './providers/providers.module.js';
import { NotificationWorkerService } from './queue/notification.worker.js';

@Module({
  imports: [ConfigModule, PrismaModule, ProvidersModule],
  providers: [NotificationWorkerService],
})
export class WorkerModule {}
