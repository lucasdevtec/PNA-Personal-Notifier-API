import { Module } from '@nestjs/common';
import { ApplicationsModule } from './applications/applications.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ConfigModule } from './config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProvidersModule } from './providers/providers.module.js';

@Module({
  imports: [ConfigModule, PrismaModule, ProvidersModule, AuthModule, ApplicationsModule],
})
export class AppModule {}
