import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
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
  CreateSupplierDto,
  SupplierListQueryDto,
  UpdateSupplierDto,
  UpsertSupplierSkuDto,
} from "./suppliers.dto.js";
import { SuppliersService } from "./suppliers.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("suppliers")
export class SuppliersController {
  constructor(
    @Inject(SuppliersService)
    private readonly suppliersService: SuppliersService,
  ) {}

  @Get()
  listSuppliers(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: SupplierListQueryDto,
  ) {
    return this.suppliersService.listSuppliers(authContext, query);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post()
  createSupplier(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateSupplierDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.suppliersService.createSupplier(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch(":id")
  updateSupplier(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSupplierDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.suppliersService.updateSupplier(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch(":id/archive")
  archiveSupplier(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ArchiveToggleDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.suppliersService.setSupplierActive(
      authContext,
      id,
      dto.isActive,
      extractMeta(req),
    );
  }

  @Get(":id/skus")
  listSupplierSkus(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.suppliersService.listSupplierSkus(authContext, id);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Put(":id/skus")
  upsertSupplierSku(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: UpsertSupplierSkuDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.suppliersService.upsertSupplierSku(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch(":id/skus/:mappingId/deactivate")
  deactivateSupplierSku(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Param("mappingId", new ParseUUIDPipe()) mappingId: string,
    @Req() req: RequestWithAuth,
  ) {
    return this.suppliersService.deactivateSupplierSku(
      authContext,
      id,
      mappingId,
      extractMeta(req),
    );
  }
}
