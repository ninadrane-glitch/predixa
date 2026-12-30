import { Module } from "@nestjs/common";
import { ExcessInventoryController } from "./excess-inventory.controller.js";
import { ExcessInventoryService } from "./excess-inventory.service.js";

@Module({
  controllers: [ExcessInventoryController],
  providers: [ExcessInventoryService],
  exports: [ExcessInventoryService],
})
export class ExcessInventoryModule {}
