import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AdminApiKeyGuard } from '../auth/auth.guards.js';
import { CreateApiKeyDto, CreateApplicationDto } from './applications.dto.js';
import { ApplicationsService } from './applications.service.js';

@Controller('applications')
@UseGuards(AdminApiKeyGuard)
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post()
  createApplication(@Body() dto: CreateApplicationDto) {
    return this.applicationsService.createApplication(dto);
  }

  @Get()
  listApplications() {
    return this.applicationsService.listApplications();
  }

  @Post(':id/keys')
  createApiKey(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CreateApiKeyDto) {
    return this.applicationsService.createApiKey(id, dto);
  }

  @Get(':id/keys')
  listApiKeys(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.applicationsService.listApiKeys(id);
  }

  @Delete(':id/keys/:keyId')
  revokeApiKey(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('keyId', new ParseUUIDPipe()) keyId: string,
  ) {
    return this.applicationsService.revokeApiKey(id, keyId);
  }
}
