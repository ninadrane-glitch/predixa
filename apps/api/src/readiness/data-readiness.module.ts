import { Module } from "@nestjs/common";
import { DataReadinessController } from "./data-readiness.controller.js";
import { DataReadinessService } from "./data-readiness.service.js";

@Module({
  controllers: [DataReadinessController],
  providers: [DataReadinessService],
})
export class DataReadinessModule {}
