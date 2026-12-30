import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { CurrentAuth, Roles } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import { ArchiveToggleDto } from "../catalog/catalog.dto.js";
import {
  CreateWarehouseDto,
  UpdateWarehouseDto,
  WarehouseListQueryDto,
} from "./warehouses.dto.js";
import { WarehousesService } from "./warehouses.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("warehouses")
export class WarehousesController {
  constructor(
    @Inject(WarehousesService)
    private readonly warehousesService: WarehousesService,
  ) {}

  @Get()
  listWarehouses(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: WarehouseListQueryDto,
  ) {
    return this.warehousesService.listWarehouses(authContext, query);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post()
  createWarehouse(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateWarehouseDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehousesService.createWarehouse(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch(":id")
  updateWarehouse(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateWarehouseDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehousesService.updateWarehouse(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch(":id/archive")
  archiveWarehouse(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ArchiveToggleDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehousesService.setWarehouseActive(
      authContext,
      id,
      dto.isActive,
      extractMeta(req),
    );
  }
}
