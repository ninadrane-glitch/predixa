import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import {
  CreateConversationDto,
  SendAssistantMessageDto,
} from "./assistant.dto.js";
import { AssistantService } from "./assistant.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("assistant")
export class AssistantController {
  constructor(
    @Inject(AssistantService)
    private readonly assistantService: AssistantService,
  ) {}

  @Get("suggested-questions")
  suggestedQuestions() {
    return this.assistantService.getSuggestedQuestions();
  }

  @Get("conversations")
  listConversations(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.assistantService.listConversations(authContext);
  }

  @Post("conversations")
  createConversation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateConversationDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.assistantService.createConversation(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Get("conversations/:id")
  getConversation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.assistantService.getConversation(authContext, id);
  }

  @Delete("conversations/:id")
  deleteConversation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.assistantService.deleteConversation(authContext, id);
  }

  @Post("conversations/:id/messages")
  sendMessage(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: SendAssistantMessageDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.assistantService.sendMessage(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }
}
