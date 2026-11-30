import { Body, Controller, Headers, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { type EvolutionWebhookPayload, WebhooksService } from './webhooks.service.js';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Post('evolution')
  @HttpCode(HttpStatus.OK)
  async handleEvolutionWebhook(
    @Headers('x-webhook-secret') headerSecret: string | undefined,
    @Headers('x-evolution-secret') altHeaderSecret: string | undefined,
    @Query('secret') querySecret: string | undefined,
    @Body() payload: EvolutionWebhookPayload,
  ) {
    const providedSecret = headerSecret ?? altHeaderSecret ?? querySecret;
    this.webhooksService.verifyEvolutionSecret(providedSecret);
    return this.webhooksService.handleEvolutionWebhook(payload ?? {});
  }
}
