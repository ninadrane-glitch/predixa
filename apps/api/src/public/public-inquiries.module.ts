import { Module } from "@nestjs/common";
import { PublicInquiriesController } from "./public-inquiries.controller.js";
import { PublicInquiriesService } from "./public-inquiries.service.js";

@Module({
  controllers: [PublicInquiriesController],
  providers: [PublicInquiriesService],
})
export class PublicInquiriesModule {}
