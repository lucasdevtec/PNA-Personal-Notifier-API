import type { Request } from 'express';

export type AuthContext =
  | {
      type: 'admin';
    }
  | {
      type: 'application';
      applicationId: string;
      applicationName: string;
      apiKeyId: string;
      rateLimitPerMinute: number;
    };

export interface AuthenticatedRequest extends Request {
  authContext?: AuthContext;
}
