import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppEnv } from '../../config/env.js';
import {
  type MessagingProvider,
  type ProviderConnectionStatus,
  ProviderError,
  type SendTextMessageInput,
  type SendTextMessageResult,
} from '../messaging-provider.interface.js';

interface EvolutionSendTextResponse {
  key?: {
    id?: string;
    remoteJid?: string;
  };
  id?: string;
  message?: unknown;
}

interface EvolutionConnectionStateResponse {
  instance?: {
    instanceName?: string;
    state?: string;
  };
  state?: string;
}

@Injectable()
export class EvolutionProvider implements MessagingProvider {
  public readonly name = 'evolution';
  private readonly logger = new Logger(EvolutionProvider.name);
  private readonly baseUrl: string;

  constructor(@Inject(APP_CONFIG) private readonly config: AppEnv) {
    this.baseUrl = config.EVOLUTION_API_URL.replace(/\/+$/, '');
  }

  async sendText(input: SendTextMessageInput): Promise<SendTextMessageResult> {
    const instance = encodeURIComponent(this.config.EVOLUTION_INSTANCE_NAME);
    const url = `${this.baseUrl}/message/sendText/${instance}`;

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: this.config.EVOLUTION_API_KEY,
        },
        body: JSON.stringify({
          number: input.recipient,
          text: input.text,
        }),
        signal: AbortSignal.timeout(this.config.EVOLUTION_REQUEST_TIMEOUT_MS),
      });
    } catch (error: unknown) {
      throw new ProviderError(
        `Evolution API network/timeout error while sending message ${input.messageId}`,
        {
          provider: this.name,
          retryable: true,
          cause: error,
        },
      );
    }

    const bodyText = await response.text();
    let parsed: EvolutionSendTextResponse | Record<string, unknown> | undefined;
    try {
      parsed = bodyText ? (JSON.parse(bodyText) as EvolutionSendTextResponse) : undefined;
    } catch {
      parsed = undefined;
    }

    if (!response.ok) {
      const retryable = response.status >= 500 || response.status === 429 || response.status === 408;
      const lowerBody = bodyText.toLowerCase();
      const looksDisconnected =
        lowerBody.includes('disconnected') ||
        lowerBody.includes('connection closed') ||
        lowerBody.includes('not connected') ||
        lowerBody.includes('close');

      if (looksDisconnected && this.config.EVOLUTION_AUTO_RECONNECT) {
        this.logger.warn(
          `Evolution instance "${this.config.EVOLUTION_INSTANCE_NAME}" appears disconnected; triggering reconnect`,
        );
        await this.reconnect().catch((reconnectError: unknown) => {
          this.logger.warn(
            `Reconnect attempt failed: ${reconnectError instanceof Error ? reconnectError.message : String(reconnectError)}`,
          );
        });
      }

      throw new ProviderError(
        `Evolution API returned HTTP ${response.status}: ${bodyText.slice(0, 300)}`,
        {
          provider: this.name,
          retryable: retryable || looksDisconnected,
          statusCode: response.status,
        },
      );
    }

    const typed = parsed as EvolutionSendTextResponse | undefined;
    const providerMessageId = typed?.key?.id ?? typed?.id ?? '';

    if (!providerMessageId) {
      this.logger.warn(
        `Evolution API sent message ${input.messageId} without returning a provider message ID`,
      );
    }

    return {
      provider: this.name,
      providerMessageId: providerMessageId || `evolution:${input.messageId}`,
      status: 'SENT',
    };
  }

  async getConnectionStatus(): Promise<ProviderConnectionStatus> {
    const instance = encodeURIComponent(this.config.EVOLUTION_INSTANCE_NAME);
    const url = `${this.baseUrl}/instance/connectionState/${instance}`;

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          apikey: this.config.EVOLUTION_API_KEY,
        },
        signal: AbortSignal.timeout(this.config.EVOLUTION_REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        const text = await response.text();
        return {
          provider: this.name,
          connected: false,
          state: 'error',
          instance: this.config.EVOLUTION_INSTANCE_NAME,
          details: `HTTP ${response.status}: ${text.slice(0, 200)}`,
        };
      }

      const data = (await response.json()) as EvolutionConnectionStateResponse;
      const state = data.instance?.state ?? data.state ?? 'unknown';
      const connected = state.toLowerCase() === 'open';

      return {
        provider: this.name,
        connected,
        state,
        instance: data.instance?.instanceName ?? this.config.EVOLUTION_INSTANCE_NAME,
      };
    } catch (error: unknown) {
      return {
        provider: this.name,
        connected: false,
        state: 'unreachable',
        instance: this.config.EVOLUTION_INSTANCE_NAME,
        details: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async reconnect(): Promise<boolean> {
    const instance = encodeURIComponent(this.config.EVOLUTION_INSTANCE_NAME);
    const url = `${this.baseUrl}/instance/restart/${instance}`;

    try {
      const response = await fetch(url, {
        method: 'PUT',
        headers: {
          apikey: this.config.EVOLUTION_API_KEY,
        },
        signal: AbortSignal.timeout(this.config.EVOLUTION_REQUEST_TIMEOUT_MS),
      });

      return response.ok;
    } catch (error: unknown) {
      this.logger.warn(
        `Failed to restart Evolution instance: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
