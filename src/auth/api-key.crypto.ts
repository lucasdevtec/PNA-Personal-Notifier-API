import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

const API_KEY_PREFIX = 'pwn';

export interface GeneratedApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function generateApiKey(pepper: string): GeneratedApiKey {
  const prefixBytes = randomBytes(4).toString('hex');
  const secretBytes = randomBytes(32).toString('hex');
  const keyPrefix = `${API_KEY_PREFIX}_${prefixBytes}`;
  const rawKey = `${keyPrefix}.${secretBytes}`;
  const keyHash = hashApiKey(rawKey, pepper);

  return {
    rawKey,
    keyPrefix,
    keyHash,
  };
}

export function hashApiKey(rawKey: string, pepper: string): string {
  return createHmac('sha256', pepper).update(rawKey).digest('hex');
}

export function safeCompareSecret(provided: string, expected: string): boolean {
  const providedDigest = createHash('sha256').update(provided).digest();
  const expectedDigest = createHash('sha256').update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

export function extractApiKeyFromHeaders(headers: IncomingHttpHeaders): string | null {
  const headerValue = headers['x-api-key'];
  if (typeof headerValue === 'string' && headerValue.trim().length > 0) {
    return headerValue.trim();
  }

  const authHeader = headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  return null;
}
