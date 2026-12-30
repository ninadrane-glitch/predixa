import { Module } from "@nestjs/common";
import { StockMatrixController } from "./stock-matrix.controller.js";
import { StockMatrixService } from "./stock-matrix.service.js";

@Module({
  controllers: [StockMatrixController],
  providers: [StockMatrixService],
})
export class StockMatrixModule {}
