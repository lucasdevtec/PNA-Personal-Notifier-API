import { Global, Module } from '@nestjs/common';
import { AdminApiKeyGuard, ApiKeyGuard, AppOrAdminGuard } from './auth.guards.js';
import { AuthService } from './auth.service.js';
import { RateLimiterService } from './rate-limiter.service.js';

@Global()
@Module({
  providers: [AuthService, RateLimiterService, ApiKeyGuard, AdminApiKeyGuard, AppOrAdminGuard],
  exports: [AuthService, RateLimiterService, ApiKeyGuard, AdminApiKeyGuard, AppOrAdminGuard],
})
export class AuthModule {}
