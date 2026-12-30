import { Module } from "@nestjs/common";
import { PurchasePlanningController } from "./purchase-planning.controller.js";
import { PurchasePlanningService } from "./purchase-planning.service.js";

@Module({
  controllers: [PurchasePlanningController],
  providers: [PurchasePlanningService],
  exports: [PurchasePlanningService],
})
export class PurchasePlanningModule {}
