import { Module } from "@nestjs/common";
import { WarehouseIntelligenceController } from "./warehouse-intelligence.controller.js";
import { WarehouseIntelligenceService } from "./warehouse-intelligence.service.js";

@Module({
  controllers: [WarehouseIntelligenceController],
  providers: [WarehouseIntelligenceService],
  exports: [WarehouseIntelligenceService],
})
export class WarehouseIntelligenceModule {}
