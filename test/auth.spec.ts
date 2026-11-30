import { type ExecutionContext, HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  extractApiKeyFromHeaders,
  generateApiKey,
  hashApiKey,
  safeCompareSecret,
} from '../src/auth/api-key.crypto.js';
import { AdminApiKeyGuard, ApiKeyGuard } from '../src/auth/auth.guards.js';
import type { AuthService } from '../src/auth/auth.service.js';
import type { AuthenticatedRequest } from '../src/auth/auth.types.js';
import type { RateLimiterService } from '../src/auth/rate-limiter.service.js';

function createMockHttpContext(headers: Record<string, string>) {
  const responseHeaders = new Map<string, string>();
  const request = { headers } as unknown as AuthenticatedRequest;
  const response = {
    setHeader: vi.fn((key: string, value: string) => {
      responseHeaders.set(key, value);
    }),
  };

  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;

  return { context, request, response, responseHeaders };
}

describe('API Key Crypto & Guards', () => {
  it('generates prefixed API keys and hashes them deterministically with pepper', () => {
    const pepper = 'super-secret-pepper-for-tests-123456';
    const generated = generateApiKey(pepper);

    expect(generated.rawKey).toMatch(/^pwn_[a-f0-9]{8}\.[a-f0-9]{64}$/);
    expect(generated.keyPrefix).toMatch(/^pwn_[a-f0-9]{8}$/);
    expect(generated.keyHash).toBe(hashApiKey(generated.rawKey, pepper));
    expect(generated.keyHash).not.toBe(hashApiKey(generated.rawKey, 'different-pepper-123456'));
  });

  it('compares secrets in constant time and extracts keys from headers', () => {
    expect(safeCompareSecret('my-secret-value', 'my-secret-value')).toBe(true);
    expect(safeCompareSecret('my-secret-value', 'other-secret')).toBe(false);

    expect(extractApiKeyFromHeaders({ 'x-api-key': 'pwn_1234.abcd' })).toBe('pwn_1234.abcd');
    expect(extractApiKeyFromHeaders({ authorization: 'Bearer pwn_5678.efgh' })).toBe('pwn_5678.efgh');
    expect(extractApiKeyFromHeaders({})).toBeNull();
  });

  it('ApiKeyGuard rejects missing or invalid keys', async () => {
    const authService = {
      validateApplicationKey: vi.fn().mockResolvedValue(null),
    } as unknown as AuthService;
    const rateLimiter = {
      consume: vi.fn(),
    } as unknown as RateLimiterService;

    const guard = new ApiKeyGuard(authService, rateLimiter);

    const missing = createMockHttpContext({});
    await expect(guard.canActivate(missing.context)).rejects.toThrow(UnauthorizedException);

    const invalid = createMockHttpContext({ 'x-api-key': 'pwn_invalid.key' });
    await expect(guard.canActivate(invalid.context)).rejects.toThrow(UnauthorizedException);
    expect(rateLimiter.consume).not.toHaveBeenCalled();
  });

  it('ApiKeyGuard attaches authContext and enforces per-app rate limits', async () => {
    const authService = {
      validateApplicationKey: vi.fn().mockResolvedValue({
        type: 'application',
        applicationId: 'app-1',
        applicationName: 'homelab',
        apiKeyId: 'key-1',
        rateLimitPerMinute: 2,
      }),
    } as unknown as AuthService;

    const rateLimiter = {
      consume: vi
        .fn()
        .mockResolvedValueOnce({ allowed: true, limit: 2, remaining: 1, resetAtSeconds: 1700000060 })
        .mockResolvedValueOnce({ allowed: false, limit: 2, remaining: 0, resetAtSeconds: 1700000060 }),
    } as unknown as RateLimiterService;

    const guard = new ApiKeyGuard(authService, rateLimiter);

    const allowedCtx = createMockHttpContext({ 'x-api-key': 'pwn_valid.key' });
    await expect(guard.canActivate(allowedCtx.context)).resolves.toBe(true);
    expect(allowedCtx.request.authContext).toMatchObject({
      type: 'application',
      applicationId: 'app-1',
    });
    expect(allowedCtx.responseHeaders.get('X-RateLimit-Remaining')).toBe('1');

    const limitedCtx = createMockHttpContext({ 'x-api-key': 'pwn_valid.key' });
    await expect(guard.canActivate(limitedCtx.context)).rejects.toSatisfy(
      (err: unknown) => err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS,
    );
  });

  it('AdminApiKeyGuard accepts valid admin key and rejects invalid key', () => {
    const authService = {
      isAdminKey: vi.fn((key: string) => key === 'admin-secret'),
    } as unknown as AuthService;

    const guard = new AdminApiKeyGuard(authService);

    const valid = createMockHttpContext({ 'x-api-key': 'admin-secret' });
    expect(guard.canActivate(valid.context)).toBe(true);
    expect(valid.request.authContext).toEqual({ type: 'admin' });

    const invalid = createMockHttpContext({ 'x-api-key': 'wrong' });
    expect(() => guard.canActivate(invalid.context)).toThrow(UnauthorizedException);
  });
});
