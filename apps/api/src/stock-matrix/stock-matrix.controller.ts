import { Controller, Get, Inject, Query } from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.decorators.js";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { StockMatrixQueryDto } from "./stock-matrix.dto.js";
import { StockMatrixService } from "./stock-matrix.service.js";

@Controller("stock-matrix")
export class StockMatrixController {
  constructor(
    @Inject(StockMatrixService)
    private readonly stockMatrixService: StockMatrixService,
  ) {}

  @Get()
  getMatrix(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: StockMatrixQueryDto,
  ) {
    return this.stockMatrixService.getMatrix(authContext, query);
  }
}
