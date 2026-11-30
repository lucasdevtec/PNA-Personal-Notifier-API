import { MessageStatus } from '@prisma/client';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const ALLOWED_PRIORITIES = ['low', 'normal', 'high'] as const;
export type PriorityInput = (typeof ALLOWED_PRIORITIES)[number];

export class CreateMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message!: string;

  @IsOptional()
  @IsIn(ALLOWED_PRIORITIES)
  priority: PriorityInput = 'normal';
}

export class ListMessagesQueryDto {
  @IsOptional()
  @IsEnum(MessageStatus)
  status?: MessageStatus;

  @IsOptional()
  @IsIn(ALLOWED_PRIORITIES)
  priority?: PriorityInput;

  @IsOptional()
  @IsUUID()
  applicationId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}
