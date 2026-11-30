import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiKeyGuard } from '../auth/auth.guards.js';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { InboundWebhooksService } from './inbound/inbound-webhooks.service.js';
import { type EvolutionWebhookPayload, WebhooksService } from './webhooks.service.js';

@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly webhooksService: WebhooksService,
    private readonly inboundWebhooksService: InboundWebhooksService,
  ) {}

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

  @Post('inbound/:source')
  @UseGuards(ApiKeyGuard)
  @HttpCode(HttpStatus.OK)
  async handleInboundWebhook(
    @Param('source') source: string,
    @Req() req: RawBodyRequest<AuthenticatedRequest>,
    @Body() payload: unknown,
  ) {
    if (!req.authContext || req.authContext.type !== 'application') {
      throw new UnauthorizedException('Application API key is required');
    }

    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(payload ?? {}), 'utf8');

    return this.inboundWebhooksService.handleInbound(source, req.authContext.applicationId, {
      headers: req.headers,
      rawBody,
      body: payload,
    });
  }
}
