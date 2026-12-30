import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  Req,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import {
  MonitoringQueryDto,
  ReportExportQueryDto,
  ReportPreviewQueryDto,
} from "./reports.dto.js";
import { ReportsService } from "./reports.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("reports")
export class ReportsController {
  constructor(
    @Inject(ReportsService) private readonly reportsService: ReportsService,
  ) {}

  @Get("definitions")
  definitions() {
    return this.reportsService.getDefinitions();
  }

  @Get("monitoring")
  monitoring(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: MonitoringQueryDto,
  ) {
    return this.reportsService.getOperationalMonitoring(authContext, query);
  }

  @Get(":reportType/preview")
  preview(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("reportType") reportType: string,
    @Query() query: ReportPreviewQueryDto,
  ) {
    return this.reportsService.preview(authContext, reportType, query);
  }

  @Get(":reportType/export")
  async exportReport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("reportType") reportType: string,
    @Query() query: ReportExportQueryDto,
    @Req() req: RequestWithAuth,
    @Res({ passthrough: true })
    res: { setHeader(name: string, value: string): unknown },
  ): Promise<StreamableFile> {
    const out = await this.reportsService.exportReport(
      authContext,
      reportType,
      query,
      extractMeta(req),
    );
    const safeName = out.fileName.replace(/["\r\n]/g, "_");
    res.setHeader("Content-Type", out.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    return new StreamableFile(out.buffer);
  }
}
