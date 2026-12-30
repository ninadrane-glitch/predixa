import { Inject, Injectable } from "@nestjs/common";
import { buildStockMatrix, type StockMatrixResult } from "@aii/database/stock-matrix";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { StockMatrixQueryDto } from "./stock-matrix.dto.js";

@Injectable()
export class StockMatrixService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async getMatrix(
    authContext: AuthenticatedContext,
    query: StockMatrixQueryDto,
  ): Promise<StockMatrixResult> {
    return buildStockMatrix({
      prisma: this.prismaService.getClient(),
      // Always derived from the verified session, never from the request payload.
      organizationId: authContext.organizationId,
      bucket: query.bucket ?? "available",
      warehouseIds: query.warehouseIds,
      includeEmptyWarehouses: query.includeEmptyWarehouses ?? false,
      grouping: query.grouping ?? "GROUPED",
    });
  }
}
