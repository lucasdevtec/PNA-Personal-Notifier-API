import { Module } from '@nestjs/common';
import { MessagesModule } from '../messages/messages.module.js';
import { ExampleWebhookAdapter } from './inbound/example.adapter.js';
import {
  INBOUND_WEBHOOK_ADAPTERS,
  type InboundWebhookAdapter,
} from './inbound/inbound-webhook.interface.js';
import { InboundWebhooksService } from './inbound/inbound-webhooks.service.js';
import { WebhooksController } from './webhooks.controller.js';
import { WebhooksService } from './webhooks.service.js';

@Module({
  imports: [MessagesModule],
  controllers: [WebhooksController],
  providers: [
    WebhooksService,
    ExampleWebhookAdapter,
    {
      provide: INBOUND_WEBHOOK_ADAPTERS,
      inject: [ExampleWebhookAdapter],
      useFactory: (example: ExampleWebhookAdapter): InboundWebhookAdapter[] => [example],
    },
    InboundWebhooksService,
  ],
})
export class WebhooksModule {}
