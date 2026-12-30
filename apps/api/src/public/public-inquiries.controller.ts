import { Body, Controller, Inject, Post, Req } from "@nestjs/common";
import type { PublicInquiryResponse } from "@aii/shared";
import { Public, SkipCsrf } from "../auth/auth.decorators.js";
import { RateLimit } from "../common/rate-limit.guard.js";
import type { RequestMeta, RequestWithAuth } from "../auth/auth.types.js";
import {
  CreateContactInquiryDto,
  CreateDemoRequestDto,
} from "./public-inquiries.dto.js";
import { PublicInquiriesService } from "./public-inquiries.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Public()
@SkipCsrf()
@Controller("public")
export class PublicInquiriesController {
  constructor(
    @Inject(PublicInquiriesService)
    private readonly publicInquiriesService: PublicInquiriesService,
  ) {}

  @RateLimit({ limit: 15, windowSeconds: 300, keyPrefix: "public-contact" })
  @Post("contact")
  async submitContact(
    @Body() dto: CreateContactInquiryDto,
    @Req() req: RequestWithAuth,
  ): Promise<PublicInquiryResponse> {
    return this.publicInquiriesService.submitContact(dto, extractMeta(req));
  }

  @RateLimit({ limit: 15, windowSeconds: 300, keyPrefix: "public-demo" })
  @Post("demo-requests")
  async submitDemoRequest(
    @Body() dto: CreateDemoRequestDto,
    @Req() req: RequestWithAuth,
  ): Promise<PublicInquiryResponse> {
    return this.publicInquiriesService.submitDemoRequest(dto, extractMeta(req));
  }
}
