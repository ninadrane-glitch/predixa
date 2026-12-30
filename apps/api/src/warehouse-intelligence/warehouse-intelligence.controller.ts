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
  ApproveRecommendationDto,
  AssignRecommendationDto,
  CancelTransferDto,
  CreateTransferDraftDto,
  DispatchTransferDto,
  EditRecommendationQtyDto,
  RecordTransferDiscrepancyDto,
  RecordTransferReceiptDto,
  RejectRecommendationDto,
  ReviewRecommendationDto,
  RunWarehouseIntelligenceDto,
  TransferListQueryDto,
  TransferRecommendationQueryDto,
  UpsertTransferLaneDto,
  UpsertWarehouseRestrictionDto,
  WarehouseComparisonQueryDto,
} from "./warehouse-intelligence.dto.js";
import { WarehouseIntelligenceService } from "./warehouse-intelligence.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("warehouse-intelligence")
export class WarehouseIntelligenceController {
  constructor(
    @Inject(WarehouseIntelligenceService)
    private readonly warehouseIntelligenceService: WarehouseIntelligenceService,
  ) {}

  @Get("dashboard")
  getDashboard(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.warehouseIntelligenceService.getDashboard(authContext);
  }

  @Get("comparison")
  getComparison(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: WarehouseComparisonQueryDto,
  ) {
    return this.warehouseIntelligenceService.getComparison(authContext, query);
  }

  @Get("lanes")
  listLanes(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.warehouseIntelligenceService.listLanes(authContext);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Put("lanes")
  upsertLane(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: UpsertTransferLaneDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.upsertLane(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Delete("lanes/:id")
  deleteLane(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.deleteLane(
      authContext,
      id,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Put("restrictions")
  upsertRestriction(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: UpsertWarehouseRestrictionDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.upsertRestriction(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("run")
  runAnalysis(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: RunWarehouseIntelligenceDto,
  ) {
    return this.warehouseIntelligenceService.runAnalysis(authContext, dto);
  }

  @Get("recommendations")
  listRecommendations(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: TransferRecommendationQueryDto,
  ) {
    return this.warehouseIntelligenceService.listRecommendations(
      authContext,
      query,
    );
  }

  @Get("recommendations/:id")
  getRecommendation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.warehouseIntelligenceService.getRecommendation(authContext, id);
  }

  @Roles("OWNER", "ADMIN", "MANAGER", "ANALYST")
  @Post("recommendations/:id/review")
  reviewRecommendation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ReviewRecommendationDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.reviewRecommendation(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch("recommendations/:id/edit")
  editRecommendationQty(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: EditRecommendationQtyDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.editRecommendationQty(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("recommendations/:id/approve")
  approveRecommendation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ApproveRecommendationDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.approveRecommendation(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("recommendations/:id/reject")
  rejectRecommendation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: RejectRecommendationDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.rejectRecommendation(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("recommendations/:id/assign")
  assignRecommendation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: AssignRecommendationDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.assignRecommendation(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("recommendations/:id/create-draft")
  createTransferDraft(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: CreateTransferDraftDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.createTransferDraft(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Get("transfers")
  listTransfers(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: TransferListQueryDto,
  ) {
    return this.warehouseIntelligenceService.listTransfers(authContext, query);
  }

  @Get("transfers/:id")
  getTransfer(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.warehouseIntelligenceService.getTransfer(authContext, id);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("transfers/:id/dispatch")
  markDispatched(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: DispatchTransferDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.markDispatched(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("transfers/:id/receipt")
  recordReceipt(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: RecordTransferReceiptDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.recordReceipt(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER", "ANALYST")
  @Post("transfers/:id/discrepancy")
  recordDiscrepancy(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: RecordTransferDiscrepancyDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.recordDiscrepancy(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("transfers/:id/cancel")
  cancelTransfer(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: CancelTransferDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.warehouseIntelligenceService.cancelTransfer(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }
}
