import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { CurrentAuth, Roles } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import {
  ApprovePurchaseDto,
  CancelPoDto,
  ChangePurchaseSupplierDto,
  ConfirmPoDto,
  CreatePoDraftDto,
  DispatchPoDto,
  EditPurchaseQtyDto,
  MarkPoRaisedDto,
  PurchaseOrderQueryDto,
  PurchaseRecommendationQueryDto,
  PurchaseReviewDto,
  RecordPoReceiptDto,
  RejectPurchaseDto,
  RunPurchasePlanningDto,
} from "./purchase-planning.dto.js";
import { PurchasePlanningService } from "./purchase-planning.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("purchase-planning")
export class PurchasePlanningController {
  constructor(
    @Inject(PurchasePlanningService)
    private readonly purchasePlanningService: PurchasePlanningService,
  ) {}

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("run")
  runAnalysis(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: RunPurchasePlanningDto,
  ) {
    return this.purchasePlanningService.runAnalysis(authContext, dto);
  }

  @Get("recommendations")
  listRecommendations(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: PurchaseRecommendationQueryDto,
  ) {
    return this.purchasePlanningService.listRecommendations(authContext, query);
  }

  @Get("recommendations/:id")
  getRecommendation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.purchasePlanningService.getRecommendation(authContext, id);
  }

  @Roles("OWNER", "ADMIN", "MANAGER", "ANALYST")
  @Post("recommendations/:id/review")
  reviewRecommendation(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: PurchaseReviewDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.reviewRecommendation(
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
    @Body() dto: EditPurchaseQtyDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.editRecommendationQty(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("recommendations/:id/change-supplier")
  changeSupplier(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ChangePurchaseSupplierDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.changeSupplier(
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
    @Body() dto: ApprovePurchaseDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.approveRecommendation(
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
    @Body() dto: RejectPurchaseDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.rejectRecommendation(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("recommendations/:id/create-po-draft")
  createPoDraft(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: CreatePoDraftDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.createPoDraft(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Get("purchase-orders")
  listPurchaseOrders(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: PurchaseOrderQueryDto,
  ) {
    return this.purchasePlanningService.listPurchaseOrders(authContext, query);
  }

  @Get("purchase-orders/:id")
  getPurchaseOrder(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.purchasePlanningService.getPurchaseOrder(authContext, id);
  }

  @Get("purchase-orders/:id/export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  async exportPoCsv(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Res({ passthrough: true })
    res: { setHeader(name: string, value: string): unknown },
  ): Promise<string> {
    const out = await this.purchasePlanningService.exportPoCsv(authContext, id);
    const safeName = out.fileName.replace(/["\r\n]/g, "_");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    return out.csv;
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("purchase-orders/:id/mark-raised")
  markPoRaised(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: MarkPoRaisedDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.markPoRaised(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("purchase-orders/:id/confirm")
  confirmPo(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ConfirmPoDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.confirmPo(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("purchase-orders/:id/dispatch")
  markPoDispatched(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: DispatchPoDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.markPoDispatched(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("purchase-orders/:id/receipt")
  recordPoReceipt(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: RecordPoReceiptDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.recordPoReceipt(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("purchase-orders/:id/cancel")
  cancelPo(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: CancelPoDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.purchasePlanningService.cancelPo(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }
}
