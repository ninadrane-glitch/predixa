import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateConversationDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  initialQuestion?: string;
}

export class SendAssistantMessageDto {
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  question!: string;
}
