import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  DATASET_TYPES,
  MAX_UPLOAD_SIZE_BYTES,
  type DatasetType,
} from "@aii/shared";
import { CurrentAuth, Roles } from "../auth/auth.decorators.js";
import { RateLimit } from "../common/rate-limit.guard.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import {
  AnalyzeImportDto,
  ConfirmImportDto,
  CreateSavedMappingDto,
  FailedRowsQueryDto,
  ImportListQueryDto,
  IssueListQueryDto,
  RetryImportDto,
  SuggestColumnsDto,
  UploadImportDto,
  ValidateImportDto,
} from "./imports.dto.js";
import {
  ImportsService,
  type UploadedSpreadsheetFile,
} from "./imports.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("imports")
export class ImportsController {
  constructor(
    @Inject(ImportsService) private readonly importsService: ImportsService,
  ) {}

  @Get()
  listImports(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: ImportListQueryDto,
  ) {
    return this.importsService.listImports(authContext, query);
  }

  @Get("mappings")
  listMappings(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query("datasetType") datasetType?: DatasetType,
  ) {
    if (datasetType && !DATASET_TYPES.includes(datasetType)) {
      throw new BadRequestException(`Unsupported datasetType "${datasetType}".`);
    }
    return this.importsService.listSavedMappings(authContext, datasetType);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("mappings")
  createMapping(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateSavedMappingDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.importsService.createSavedMapping(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @RateLimit({ limit: 30, windowSeconds: 60, keyPrefix: "imports-upload" })
  @Post("upload")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
    }),
  )
  uploadImport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @UploadedFile() file: UploadedSpreadsheetFile | undefined,
    @Body() dto: UploadImportDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.importsService.uploadImport(
      authContext,
      file,
      dto,
      extractMeta(req),
    );
  }

  @Get(":id")
  getImportJob(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.importsService.getImportJob(authContext, id);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/analyze")
  analyzeImport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: AnalyzeImportDto,
  ) {
    return this.importsService.analyzeImport(authContext, id, dto);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/validate")
  validateImport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ValidateImportDto,
  ) {
    return this.importsService.validateImport(authContext, id, dto);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/confirm")
  confirmImport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ConfirmImportDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.importsService.confirmImport(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post(":id/retry")
  retryImport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuth,
    @Body() dto: RetryImportDto,
  ) {
    return this.importsService.retryImport(
      authContext,
      id,
      extractMeta(req),
      dto.processSync,
    );
  }

  /**
   * Asks for help naming columns the deterministic matcher did not recognise.
   * Suggestions only: the person still confirms every mapping.
   */
  @Post(":id/suggest-columns")
  suggestColumns(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: SuggestColumnsDto,
  ) {
    return this.importsService.suggestUnmappedColumns(authContext, id, dto);
  }

  /**
   * Removes an import and everything it wrote. Used to undo a file that was
   * uploaded by mistake, so its numbers stop counting.
   */
  @Roles("OWNER", "ADMIN", "MANAGER")
  @Delete(":id")
  deleteImport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() req: RequestWithAuth,
  ) {
    return this.importsService.deleteImport(authContext, id, extractMeta(req));
  }

  /**
   * Plain-English reading of what happened to an uploaded file: a verdict and
   * the reasons rows were rejected, each with a fix.
   */
  @Get(":id/explain")
  explainImport(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.importsService.explainImport(authContext, id);
  }

  @Get(":id/issues")
  listIssues(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Query() query: IssueListQueryDto,
  ) {
    return this.importsService.listIssues(authContext, id, query);
  }

  @Get(":id/failed-rows.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  async downloadFailedRows(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Query() query: FailedRowsQueryDto,
    @Res({ passthrough: true })
    res: { setHeader(name: string, value: string): unknown },
  ): Promise<string> {
    const exported = await this.importsService.exportFailedRowsCsv(
      authContext,
      id,
      Boolean(query.includeWarnings),
    );
    const safeFileName = exported.fileName.replace(/["\r\n]/g, "_");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeFileName}"`,
    );
    return exported.csv;
  }
}
