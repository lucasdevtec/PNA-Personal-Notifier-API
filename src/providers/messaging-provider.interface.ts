export const MESSAGING_PROVIDER = Symbol('MESSAGING_PROVIDER');

export interface SendTextMessageInput {
  recipient: string;
  text: string;
  messageId: string;
}

export interface SendTextMessageResult {
  provider: string;
  providerMessageId: string;
  status: 'SENT';
}

export interface ProviderConnectionStatus {
  provider: string;
  connected: boolean;
  state: string;
  instance?: string;
  details?: string;
}

export class ProviderError extends Error {
  public readonly retryable: boolean;
  public readonly statusCode?: number;
  public readonly provider: string;

  constructor(
    message: string,
    options: {
      provider: string;
      retryable: boolean;
      statusCode?: number;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options.cause });
    this.name = 'ProviderError';
    this.provider = options.provider;
    this.retryable = options.retryable;
    this.statusCode = options.statusCode;
  }
}

export interface MessagingProvider {
  readonly name: string;
  sendText(input: SendTextMessageInput): Promise<SendTextMessageResult>;
  getConnectionStatus(): Promise<ProviderConnectionStatus>;
  reconnect(): Promise<boolean>;
}
