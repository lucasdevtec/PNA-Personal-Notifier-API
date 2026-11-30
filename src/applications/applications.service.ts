import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { generateApiKey } from '../auth/api-key.crypto.js';
import { APP_CONFIG, type AppEnv } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateApiKeyDto, CreateApplicationDto } from './applications.dto.js';

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppEnv,
  ) {}

  async createApplication(dto: CreateApplicationDto) {
    try {
      return await this.prisma.application.create({
        data: {
          name: dto.name.trim(),
          description: dto.description?.trim() ?? null,
          rateLimitPerMinute: dto.rateLimitPerMinute ?? this.config.DEFAULT_RATE_LIMIT_PER_MINUTE,
        },
        select: {
          id: true,
          name: true,
          description: true,
          isActive: true,
          rateLimitPerMinute: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(`Application "${dto.name}" already exists`);
      }
      throw error;
    }
  }

  async listApplications() {
    const apps = await this.prisma.application.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        description: true,
        isActive: true,
        rateLimitPerMinute: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            apiKeys: {
              where: { revokedAt: null },
            },
            messages: true,
          },
        },
      },
    });

    return apps.map((app) => ({
      id: app.id,
      name: app.name,
      description: app.description,
      isActive: app.isActive,
      rateLimitPerMinute: app.rateLimitPerMinute,
      activeKeysCount: app._count.apiKeys,
      messagesCount: app._count.messages,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
    }));
  }

  async createApiKey(applicationId: string, dto: CreateApiKeyDto) {
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: { id: true, name: true, isActive: true },
    });

    if (!app) {
      throw new NotFoundException(`Application ${applicationId} not found`);
    }

    const generated = generateApiKey(this.config.API_KEY_PEPPER);

    const record = await this.prisma.apiKey.create({
      data: {
        applicationId: app.id,
        name: dto.name.trim(),
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
      },
      select: {
        id: true,
        applicationId: true,
        name: true,
        keyPrefix: true,
        createdAt: true,
      },
    });

    return {
      ...record,
      apiKey: generated.rawKey,
      warning: 'Store this API key securely now. It will not be shown again.',
    };
  }

  async listApiKeys(applicationId: string) {
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: { id: true },
    });

    if (!app) {
      throw new NotFoundException(`Application ${applicationId} not found`);
    }

    return this.prisma.apiKey.findMany({
      where: { applicationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        revokedAt: true,
        lastUsedAt: true,
        createdAt: true,
      },
    });
  }

  async revokeApiKey(applicationId: string, keyId: string) {
    const key = await this.prisma.apiKey.findFirst({
      where: { id: keyId, applicationId },
      select: { id: true, revokedAt: true },
    });

    if (!key) {
      throw new NotFoundException(`API key ${keyId} not found for application ${applicationId}`);
    }

    if (key.revokedAt) {
      return { id: key.id, revokedAt: key.revokedAt, alreadyRevoked: true };
    }

    const updated = await this.prisma.apiKey.update({
      where: { id: key.id },
      data: { revokedAt: new Date() },
      select: { id: true, keyPrefix: true, revokedAt: true },
    });

    return {
      ...updated,
      alreadyRevoked: false,
    };
  }
}
