import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { extractApiKeyFromHeaders } from './api-key.crypto.js';
import { AuthService } from './auth.service.js';
import type { AuthenticatedRequest } from './auth.types.js';
import { RateLimiterService } from './rate-limiter.service.js';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly rateLimiter: RateLimiterService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const response = context.switchToHttp().getResponse<Response>();

    const rawKey = extractApiKeyFromHeaders(request.headers);
    if (!rawKey) {
      throw new UnauthorizedException('Missing API key');
    }

    const appContext = await this.authService.validateApplicationKey(rawKey);
    if (!appContext) {
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    const rateLimit = await this.rateLimiter.consume(
      appContext.applicationId,
      appContext.rateLimitPerMinute,
    );

    response.setHeader('X-RateLimit-Limit', String(rateLimit.limit));
    response.setHeader('X-RateLimit-Remaining', String(rateLimit.remaining));
    response.setHeader('X-RateLimit-Reset', String(rateLimit.resetAtSeconds));

    if (!rateLimit.allowed) {
      throw new HttpException('Rate limit exceeded for this application', HttpStatus.TOO_MANY_REQUESTS);
    }

    request.authContext = appContext;
    return true;
  }
}

@Injectable()
export class AdminApiKeyGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const rawKey = extractApiKeyFromHeaders(request.headers);

    if (!rawKey || !this.authService.isAdminKey(rawKey)) {
      throw new UnauthorizedException('Invalid admin API key');
    }

    request.authContext = { type: 'admin' };
    return true;
  }
}

@Injectable()
export class AppOrAdminGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly apiKeyGuard: ApiKeyGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const rawKey = extractApiKeyFromHeaders(request.headers);

    if (!rawKey) {
      throw new UnauthorizedException('Missing API key');
    }

    if (this.authService.isAdminKey(rawKey)) {
      request.authContext = { type: 'admin' };
      return true;
    }

    return this.apiKeyGuard.canActivate(context);
  }
}
