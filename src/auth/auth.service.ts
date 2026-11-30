import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppEnv } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashApiKey, safeCompareSecret } from './api-key.crypto.js';
import type { AuthContext } from './auth.types.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppEnv,
  ) {}

  isAdminKey(rawKey: string): boolean {
    return safeCompareSecret(rawKey, this.config.ADMIN_API_KEY);
  }

  async validateApplicationKey(rawKey: string): Promise<Extract<AuthContext, { type: 'application' }> | null> {
    const keyHash = hashApiKey(rawKey, this.config.API_KEY_PEPPER);

    const apiKey = await this.prisma.apiKey.findUnique({
      where: { keyHash },
      include: { application: true },
    });

    if (!apiKey || apiKey.revokedAt !== null || !apiKey.application.isActive) {
      return null;
    }

    // Update lastUsedAt without blocking the request path
    void this.prisma.apiKey
      .update({
        where: { id: apiKey.id },
        data: { lastUsedAt: new Date() },
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `Failed to update lastUsedAt for API key ${apiKey.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });

    return {
      type: 'application',
      applicationId: apiKey.application.id,
      applicationName: apiKey.application.name,
      apiKeyId: apiKey.id,
      rateLimitPerMinute: apiKey.application.rateLimitPerMinute,
    };
  }
}
