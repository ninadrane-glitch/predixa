import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type {
  AssistantCitation,
  AssistantConversationDetail,
  AssistantConversationSummary,
  AssistantIntent,
  AssistantMessageItem,
  AssistantSupportingMetric,
  AssistantToolCallRecord,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  CreateConversationDto,
  SendAssistantMessageDto,
} from "./assistant.dto.js";
import {
  ASSISTANT_SUGGESTED_QUESTIONS,
  AssistantToolsService,
} from "./assistant-tools.service.js";
import { createConfiguredLlmProvider } from "./llm-provider.js";

@Injectable()
export class AssistantService {
  private readonly llmProvider = createConfiguredLlmProvider();

  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
    @Inject(AssistantToolsService)
    private readonly toolsService: AssistantToolsService,
  ) {}

  getSuggestedQuestions() {
    return ASSISTANT_SUGGESTED_QUESTIONS;
  }

  async listConversations(
    authContext: AuthenticatedContext,
  ): Promise<AssistantConversationSummary[]> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.assistantConversation.findMany({
      where: {
        organizationId: authContext.organizationId,
        userId: authContext.userId,
      },
      include: {
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { content: true },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 30,
    });

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      lastMessagePreview: r.messages[0]?.content.slice(0, 120) ?? null,
    }));
  }

  private serializeMessage(m: {
    id: string;
    conversationId: string;
    role: string;
    content: string;
    intent: string | null;
    toolCallsJson: unknown;
    citationsJson: unknown;
    supportingValuesJson: unknown;
    recommendedAction: string | null;
    calculationExplanation: string | null;
    dataTimestamp: string | null;
    assumptionsJson: unknown;
    warningsJson: unknown;
    providerUsed: string | null;
    createdAt: Date;
  }): AssistantMessageItem {
    return {
      id: m.id,
      conversationId: m.conversationId,
      role: m.role === "USER" ? "USER" : "ASSISTANT",
      content: m.content,
      intent: (m.intent as AssistantIntent | null) ?? null,
      toolCalls: Array.isArray(m.toolCallsJson)
        ? (m.toolCallsJson as AssistantToolCallRecord[])
        : [],
      citations: Array.isArray(m.citationsJson)
        ? (m.citationsJson as AssistantCitation[])
        : [],
      supportingValues: Array.isArray(m.supportingValuesJson)
        ? (m.supportingValuesJson as AssistantSupportingMetric[])
        : [],
      recommendedAction: m.recommendedAction,
      calculationExplanation: m.calculationExplanation,
      dataTimestamp: m.dataTimestamp,
      assumptions: Array.isArray(m.assumptionsJson)
        ? (m.assumptionsJson as string[])
        : [],
      warnings: Array.isArray(m.warningsJson)
        ? (m.warningsJson as string[])
        : [],
      providerUsed: m.providerUsed,
      createdAt: m.createdAt.toISOString(),
    };
  }

  async getConversation(
    authContext: AuthenticatedContext,
    conversationId: string,
  ): Promise<AssistantConversationDetail> {
    const prisma = this.prismaService.getClient();
    const conv = await prisma.assistantConversation.findFirst({
      where: {
        id: conversationId,
        organizationId: authContext.organizationId,
        userId: authContext.userId,
      },
      include: {
        messages: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!conv) {
      throw new NotFoundException(
        "Assistant conversation not found in this organization.",
      );
    }

    return {
      id: conv.id,
      title: conv.title,
      createdAt: conv.createdAt.toISOString(),
      updatedAt: conv.updatedAt.toISOString(),
      messages: conv.messages.map((m) => this.serializeMessage(m)),
    };
  }

  async createConversation(
    authContext: AuthenticatedContext,
    dto: CreateConversationDto,
    meta: RequestMeta,
  ): Promise<AssistantConversationDetail> {
    const prisma = this.prismaService.getClient();
    const title =
      dto.title?.trim() ||
      dto.initialQuestion?.trim().slice(0, 72) ||
      "Inventory Intelligence Q&A";

    const conv = await prisma.assistantConversation.create({
      data: {
        organizationId: authContext.organizationId,
        userId: authContext.userId,
        title,
      },
    });

    if (dto.initialQuestion?.trim()) {
      return this.sendMessage(
        authContext,
        conv.id,
        { question: dto.initialQuestion.trim() },
        meta,
      );
    }

    return {
      id: conv.id,
      title: conv.title,
      createdAt: conv.createdAt.toISOString(),
      updatedAt: conv.updatedAt.toISOString(),
      messages: [],
    };
  }

  async deleteConversation(
    authContext: AuthenticatedContext,
    conversationId: string,
  ) {
    const prisma = this.prismaService.getClient();
    const conv = await prisma.assistantConversation.findFirst({
      where: {
        id: conversationId,
        organizationId: authContext.organizationId,
        userId: authContext.userId,
      },
    });
    if (!conv) {
      throw new NotFoundException(
        "Assistant conversation not found in this organization.",
      );
    }
    await prisma.assistantConversation.delete({ where: { id: conv.id } });
    return { deleted: true };
  }

  async sendMessage(
    authContext: AuthenticatedContext,
    conversationId: string,
    dto: SendAssistantMessageDto,
    meta: RequestMeta,
  ): Promise<AssistantConversationDetail> {
    const prisma = this.prismaService.getClient();
    const conv = await prisma.assistantConversation.findFirst({
      where: {
        id: conversationId,
        organizationId: authContext.organizationId,
        userId: authContext.userId,
      },
    });
    if (!conv) {
      throw new NotFoundException(
        "Assistant conversation not found in this organization.",
      );
    }

    const question = dto.question.trim();

    // Execute approved deterministic backend tools strictly scoped to active organizationId
    const resolved = await this.toolsService.resolveQuestion(
      authContext.organizationId,
      question,
    );

    // Explain strictly via replaceable LLM provider using verified tool outputs
    const explanation = await this.llmProvider.explain({
      question,
      intent: resolved.intent,
      directAnswer: resolved.directAnswer,
      supportingValues: resolved.supportingValues,
      recommendedAction: resolved.recommendedAction,
      calculationExplanation: resolved.calculationExplanation,
      dataTimestamp: resolved.dataTimestamp,
      assumptions: resolved.assumptions,
      warnings: resolved.warnings,
    });

    await prisma.$transaction(async (tx) => {
      await tx.assistantMessage.create({
        data: {
          organizationId: authContext.organizationId,
          conversationId: conv.id,
          role: "USER",
          content: question,
        },
      });

      await tx.assistantMessage.create({
        data: {
          organizationId: authContext.organizationId,
          conversationId: conv.id,
          role: "ASSISTANT",
          content: explanation.narrative,
          intent: resolved.intent,
          toolCallsJson: resolved.toolCalls as object,
          citationsJson: resolved.citations as object,
          supportingValuesJson: resolved.supportingValues as object,
          recommendedAction: resolved.recommendedAction,
          calculationExplanation: resolved.calculationExplanation,
          dataTimestamp: resolved.dataTimestamp,
          assumptionsJson: resolved.assumptions as object,
          warningsJson: resolved.warnings as object,
          providerUsed: explanation.providerUsed,
        },
      });

      await tx.assistantConversation.update({
        where: { id: conv.id },
        data: {
          ...(conv.title === "Inventory Intelligence Q&A"
            ? { title: question.slice(0, 72) }
            : {}),
          updatedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "ASSISTANT_QUERY_EXECUTED",
          entityType: "AssistantConversation",
          entityId: conv.id,
          metadataJson: {
            intent: resolved.intent,
            tools: resolved.toolCalls.map((t) => t.toolName),
            providerUsed: explanation.providerUsed,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    return this.getConversation(authContext, conv.id);
  }
}
