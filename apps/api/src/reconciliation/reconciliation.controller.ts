import {
  Body,
  Controller,
  Delete,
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
import {
  AliasListQueryDto,
  ConflictListQueryDto,
  CreateSkuAliasDto,
  CreateSourceSystemDto,
  CreateWarehouseAliasDto,
  PositionListQueryDto,
  RawRecordListQueryDto,
  ReconciliationRunDto,
  ResolveConflictDto,
  UpdateSkuAliasDto,
  UpdateWarehouseAliasDto,
  UpsertSourceOwnershipRuleDto,
} from "./reconciliation.dto.js";
import { ImportsService } from "../imports/imports.service.js";
import { ReconciliationService } from "./reconciliation.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("reconciliation")
export class ReconciliationController {
  constructor(
    @Inject(ReconciliationService)
    private readonly reconciliationService: ReconciliationService,
    @Inject(ImportsService)
    private readonly importsService: ImportsService,
  ) {}

  @Get("sources")
  listSources(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.reconciliationService.listSourceSystems(authContext);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("sources")
  createSource(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateSourceSystemDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.createSourceSystem(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Get("sku-aliases")
  listSkuAliases(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: AliasListQueryDto,
  ) {
    return this.reconciliationService.listSkuAliases(authContext, query);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("sku-aliases")
  createSkuAlias(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateSkuAliasDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.createSkuAlias(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch("sku-aliases/:id")
  updateSkuAlias(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSkuAliasDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.updateSkuAlias(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("sku-aliases/suggest")
  suggestSkuCandidates(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.suggestCandidates(
      authContext,
      extractMeta(req),
    );
  }

  @Get("warehouse-aliases")
  listWarehouseAliases(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: AliasListQueryDto,
  ) {
    return this.reconciliationService.listWarehouseAliases(authContext, query);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("warehouse-aliases")
  createWarehouseAlias(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateWarehouseAliasDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.createWarehouseAlias(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch("warehouse-aliases/:id")
  updateWarehouseAlias(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateWarehouseAliasDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.updateWarehouseAlias(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Get("source-rules")
  listSourceRules(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.reconciliationService.listSourceRules(authContext);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("source-rules/auto-prioritize")
  autoPrioritizeSourceRules(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.autoPrioritizeSourceRules(
      authContext,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Put("source-rules")
  upsertSourceRule(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: UpsertSourceOwnershipRuleDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.upsertSourceRule(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Delete("source-rules/:id")
  deactivateSourceRule(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.deactivateSourceRule(
      authContext,
      id,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("run")
  runReconciliation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: ReconciliationRunDto,
  ) {
    return this.reconciliationService.runReconciliation(authContext, dto);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("reprocess-import/:importJobId")
  async reprocessImport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("importJobId", new ParseUUIDPipe()) importJobId: string,
  ) {
    const result = await this.reconciliationService.reprocessImport(
      authContext,
      importJobId,
    );
    // Recovered rows change the figures, exactly as a new upload does.
    await this.importsService.runAgentsForImport(
      authContext.organizationId,
      importJobId,
      authContext.userId,
    );
    return result;
  }

  @Get("positions")
  listPositions(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: PositionListQueryDto,
  ) {
    return this.reconciliationService.listPositions(authContext, query);
  }

  @Get("conflicts")
  listConflicts(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: ConflictListQueryDto,
  ) {
    return this.reconciliationService.listConflicts(authContext, query);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("conflicts/:id/resolve")
  resolveConflict(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ResolveConflictDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.reconciliationService.resolveConflict(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Get("raw-records")
  listRawRecords(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: RawRecordListQueryDto,
  ) {
    return this.reconciliationService.listRawRecords(authContext, query);
  }
}
