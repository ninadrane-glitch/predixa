import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { CurrentAuth, Roles } from "../auth/auth.decorators.js";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import {
  AccuracyListQueryDto,
  ForecastListQueryDto,
  RunForecastingDto,
  SimulateStockoutDto,
  StockoutListQueryDto,
  WarehouseActionsQueryDto,
} from "./forecasting.dto.js";
import { ForecastingService } from "./forecasting.service.js";

@Controller()
export class ForecastingController {
  constructor(
    @Inject(ForecastingService)
    private readonly forecastingService: ForecastingService,
  ) {}

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("forecasting/run")
  runForecasting(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: RunForecastingDto,
  ) {
    return this.forecastingService.runIntelligence(authContext, dto);
  }

  @Get("forecasting")
  listForecasts(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: ForecastListQueryDto,
  ) {
    return this.forecastingService.listForecasts(authContext, query);
  }

  @Get("forecasting/warehouse-actions")
  listWarehouseActions(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: WarehouseActionsQueryDto,
  ) {
    return this.forecastingService.listWarehouseActions(authContext, query);
  }

  @Get("forecasting/accuracy")
  listAccuracy(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: AccuracyListQueryDto,
  ) {
    return this.forecastingService.listAccuracy(authContext, query);
  }

  @Get("forecasting/sku/:skuId")
  getSkuForecastDetail(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("skuId", new ParseUUIDPipe()) skuId: string,
  ) {
    return this.forecastingService.getSkuForecastDetail(authContext, skuId);
  }

  @Get("stockout-intelligence")
  listStockoutRisks(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: StockoutListQueryDto,
  ) {
    return this.forecastingService.listStockoutRisks(authContext, query);
  }

  @Get("stockout-intelligence/sku/:skuId")
  getSkuStockoutDetail(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("skuId", new ParseUUIDPipe()) skuId: string,
  ) {
    return this.forecastingService.getSkuStockoutDetail(authContext, skuId);
  }

  @Post("stockout-intelligence/simulate")
  simulateScenario(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: SimulateStockoutDto,
  ) {
    return this.forecastingService.simulateScenario(authContext, dto);
  }
}
