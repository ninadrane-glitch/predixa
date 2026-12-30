import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type { PublicInquiryResponse } from "@aii/shared";
import type { RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  CreateContactInquiryDto,
  CreateDemoRequestDto,
} from "./public-inquiries.dto.js";

@Injectable()
export class PublicInquiriesService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async submitContact(
    dto: CreateContactInquiryDto,
    meta: RequestMeta,
  ): Promise<PublicInquiryResponse> {
    this.assertHumanSubmission(dto.website);
    const prisma = this.prismaService.getClient();

    const record = await prisma.publicInquiry.create({
      data: {
        type: "CONTACT",
        status: "NEW",
        fullName: dto.fullName.trim(),
        workEmail: dto.workEmail.trim().toLowerCase(),
        companyName: dto.companyName.trim(),
        phone: dto.phone?.trim() || null,
        topic: dto.topic?.trim() || "General Inquiry",
        message: dto.message.trim(),
        sourcePath: "/contact",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return {
      id: record.id,
      type: record.type,
      status: record.status,
      submittedAt: record.createdAt.toISOString(),
      message: "Thank you. Your inquiry has been recorded for our team.",
    };
  }

  async submitDemoRequest(
    dto: CreateDemoRequestDto,
    meta: RequestMeta,
  ): Promise<PublicInquiryResponse> {
    this.assertHumanSubmission(dto.website);
    const prisma = this.prismaService.getClient();

    const record = await prisma.publicInquiry.create({
      data: {
        type: "DEMO_REQUEST",
        status: "NEW",
        fullName: dto.fullName.trim(),
        workEmail: dto.workEmail.trim().toLowerCase(),
        companyName: dto.companyName.trim(),
        phone: dto.phone?.trim() || null,
        warehouseBand: dto.warehouseBand,
        skuBand: dto.skuBand,
        primaryChallenge: dto.primaryChallenge?.trim() || null,
        message: dto.message?.trim() || null,
        sourcePath: "/book-demo",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return {
      id: record.id,
      type: record.type,
      status: record.status,
      submittedAt: record.createdAt.toISOString(),
      message:
        "Your demo request has been saved. Our team will reach out to schedule a walkthrough.",
    };
  }

  private assertHumanSubmission(honeypot?: string): void {
    if (honeypot && honeypot.trim().length > 0) {
      throw new BadRequestException("Submission could not be accepted.");
    }
  }
}
