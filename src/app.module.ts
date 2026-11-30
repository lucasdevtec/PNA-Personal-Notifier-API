import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProvidersModule } from './providers/providers.module.js';

@Module({
  imports: [ConfigModule, PrismaModule, ProvidersModule],
})
export class AppModule {}
