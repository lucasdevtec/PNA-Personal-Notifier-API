import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { APP_CONFIG, type AppEnv } from '../config/env.js';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtSeconds: number;
}

@Injectable()
export class RateLimiterService implements OnModuleDestroy {
  private readonly logger = new Logger(RateLimiterService.name);
  private readonly redis: Redis;

  constructor(@Inject(APP_CONFIG) config: AppEnv) {
    this.redis = new Redis({
      host: config.VALKEY_HOST,
      port: config.VALKEY_PORT,
      password: config.VALKEY_PASSWORD || undefined,
      db: config.VALKEY_DB,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    this.redis.on('error', (error: Error) => {
      this.logger.warn(`Valkey rate-limiter connection error: ${error.message}`);
    });
  }

  async consume(applicationId: string, limitPerMinute: number): Promise<RateLimitResult> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const windowId = Math.floor(nowSeconds / 60);
    const resetAtSeconds = (windowId + 1) * 60;
    const ttlSeconds = Math.max(1, resetAtSeconds - nowSeconds);
    const key = `pwn:ratelimit:${applicationId}:${windowId}`;

    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, ttlSeconds + 1);
    }

    const remaining = Math.max(0, limitPerMinute - count);

    return {
      allowed: count <= limitPerMinute,
      limit: limitPerMinute,
      remaining,
      resetAtSeconds,
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis.status !== 'end') {
      await this.redis.quit().catch(() => {
        this.redis.disconnect();
      });
    }
  }
}
