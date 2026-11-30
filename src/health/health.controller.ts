import { Controller, Get, HttpStatus, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AdminApiKeyGuard } from '../auth/auth.guards.js';
import { HealthService } from './health.service.js';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  async getHealth(@Res() res: Response): Promise<void> {
    const health = await this.healthService.checkAppHealth();
    const statusCode = health.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE;
    res.status(statusCode).json(health);
  }

  @Get('whatsapp')
  @UseGuards(AdminApiKeyGuard)
  async getWhatsAppHealth(@Res() res: Response): Promise<void> {
    const health = await this.healthService.checkWhatsAppHealth();
    const statusCode = health.connected ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE;
    res.status(statusCode).json(health);
  }
}
