import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiKeyGuard, AppOrAdminGuard } from '../auth/auth.guards.js';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { CreateMessageDto, ListMessagesQueryDto } from './messages.dto.js';
import { MessagesService } from './messages.service.js';

@Controller('messages')
export class MessagesController {
  constructor(private readonly messagesService: MessagesService) {}

  @Post()
  @UseGuards(ApiKeyGuard)
  @HttpCode(HttpStatus.ACCEPTED)
  createMessage(@Req() req: AuthenticatedRequest, @Body() dto: CreateMessageDto) {
    if (!req.authContext || req.authContext.type !== 'application') {
      throw new UnauthorizedException('Application API key is required');
    }

    return this.messagesService.createMessage(req.authContext.applicationId, dto);
  }

  @Get()
  @UseGuards(AppOrAdminGuard)
  listMessages(@Req() req: AuthenticatedRequest, @Query() query: ListMessagesQueryDto) {
    if (!req.authContext) {
      throw new UnauthorizedException();
    }

    return this.messagesService.listMessages(req.authContext, query);
  }

  @Get(':id')
  @UseGuards(AppOrAdminGuard)
  getMessageById(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    if (!req.authContext) {
      throw new UnauthorizedException();
    }

    return this.messagesService.getMessageById(req.authContext, id);
  }
}
