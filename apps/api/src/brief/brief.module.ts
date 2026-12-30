import { Module } from "@nestjs/common";
import { ForecastingModule } from "../forecasting/forecasting.module.js";
import { ExcessInventoryModule } from "../excess-inventory/excess-inventory.module.js";
import { PurchasePlanningModule } from "../purchase-planning/purchase-planning.module.js";
import { WarehouseIntelligenceModule } from "../warehouse-intelligence/warehouse-intelligence.module.js";
import { BriefController } from "./brief.controller.js";
import { BriefService } from "./brief.service.js";

/**
 * Cross-cutting AI layer: turns the deterministic numbers behind each
 * intelligence screen into a plain-English brief, reusing the feature
 * services so no calculation is duplicated.
 */
@Module({
  imports: [
    ForecastingModule,
    ExcessInventoryModule,
    PurchasePlanningModule,
    WarehouseIntelligenceModule,
  ],
  controllers: [BriefController],
  providers: [BriefService],
})
export class BriefModule {}
