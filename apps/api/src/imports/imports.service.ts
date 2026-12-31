import { createHash } from "node:crypto";
import {
  suggestUnknownColumnMappings,
  type AssistedMapping,
} from "./column-mapping-assist.js";
import path from "node:path";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from "@nestjs/common";
import {
  executeImportJob,
  parseTabularBuffer,
  refreshDerivedDataAfterImport,
  validateImportDataset,
} from "@aii/database/imports";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  DATASET_SPECS,
  MAX_UPLOAD_SIZE_BYTES,
  explainImportIssue,
  explainImportOutcome,
  findDuplicateTargetMappings,
  suggestColumnMappings,
  type DatasetType,
  type ImportExplanation,
  type ImportIssueGroup,
  type ImportIssueItem,
  type ImportJobSummary,
  type ImportUploadInspection,
  type ImportValidationResult,
  type PaginatedResult,
  type SavedImportMappingItem,
  type SourceSystemType,
} from "@aii/shared";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { ImportQueueService } from "./import-queue.service.js";
import type {
  AnalyzeImportDto,
  SuggestColumnsDto,
  ConfirmImportDto,
  CreateSavedMappingDto,
  ImportListQueryDto,
  IssueListQueryDto,
  UploadImportDto,
  ValidateImportDto,
} from "./imports.dto.js";

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function deriveSourceSystemCode(
  sourceSystemType?: SourceSystemType,
  sourceSystemName?: string | null,
): string {
  const trimmedName = sourceSystemName?.trim();
  if (trimmedName) {
    const slug = trimmedName
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48);
    if (slug) {
      return slug;
    }
  }
  return sourceSystemType ?? "FILE_UPLOAD";
}

export interface UploadedSpreadsheetFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

function serializeImportJob(row: {
  id: string;
  datasetType: DatasetType;
  fileName: string;
  fileSizeBytes: number;
  fileHash: string;
  sheetName: string | null;
  sourceSystemName: string | null;
  snapshotAt: Date | null;
  status: ImportJobSummary["status"];
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  duplicateRows: number;
  unmappedSkuRows: number;
  unmappedWarehouseRows: number;
  createdSnapshotsCount: number;
  errorMessage: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
}): ImportJobSummary {
  return {
    id: row.id,
    datasetType: row.datasetType,
    fileName: row.fileName,
    fileSizeBytes: row.fileSizeBytes,
    fileHash: row.fileHash,
    sheetName: row.sheetName,
    sourceSystemName: row.sourceSystemName,
    snapshotAt: row.snapshotAt ? row.snapshotAt.toISOString() : null,
    status: row.status,
    totalRows: row.totalRows,
    validRows: row.validRows,
    errorRows: row.errorRows,
    warningRows: row.warningRows,
    duplicateRows: row.duplicateRows,
    unmappedSkuRows: row.unmappedSkuRows,
    unmappedWarehouseRows: row.unmappedWarehouseRows,
    createdSnapshotsCount: row.createdSnapshotsCount,
    errorMessage: row.errorMessage,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Hosting closes a request at about 100s, and nobody should watch a spinner that long. */
const REFRESH_WAIT_MS = 25_000;

@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);

  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
    @Inject(ImportQueueService)
    private readonly importQueueService: ImportQueueService,
  ) {}

  private validateUploadedFile(file?: UploadedSpreadsheetFile): {
    extension: ".xlsx" | ".csv";
    mimeType: string;
    fileName: string;
    buffer: Buffer;
  } {
    if (!file) {
      throw new BadRequestException(
        "No file uploaded. Attach an .xlsx or .csv file.",
      );
    }

    const fileName = path.basename(file.originalname || "upload").trim();
    const ext = path.extname(fileName).toLowerCase();
    if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext as ".xlsx" | ".csv")) {
      throw new BadRequestException(
        `Unsupported file extension "${ext || "unknown"}". Only .xlsx and .csv files are accepted.`,
      );
    }

    if (!file.buffer || file.buffer.length === 0) {
      throw new BadRequestException("Uploaded file is empty.");
    }

    if (file.buffer.length > MAX_UPLOAD_SIZE_BYTES) {
      throw new PayloadTooLargeException(
        `Uploaded file exceeds the ${String(MAX_UPLOAD_SIZE_BYTES / (1024 * 1024))} MB limit.`,
      );
    }

    if (ext === ".xlsx") {
      if (
        file.buffer.length < 4 ||
        file.buffer[0] !== 0x50 ||
        file.buffer[1] !== 0x4b
      ) {
        throw new BadRequestException(
          "Invalid XLSX file signature. Please upload a valid Excel (.xlsx) workbook.",
        );
      }
      return {
        extension: ".xlsx",
        mimeType:
          file.mimetype ||
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        fileName,
        buffer: file.buffer,
      };
    }

    if (file.buffer.includes(0)) {
      throw new BadRequestException(
        "Uploaded CSV file appears to contain binary NUL bytes.",
      );
    }

    return {
      extension: ".csv",
      mimeType: file.mimetype || "text/csv",
      fileName,
      buffer: file.buffer,
    };
  }

  private sanitizeColumnMap(
    datasetType: DatasetType,
    rawMap: Record<string, string>,
  ): Record<string, string> {
    const allowedTargets = new Set(
      DATASET_SPECS[datasetType].fields.map((f) => f.key),
    );
    const cleaned: Record<string, string> = {};
    const usedTargets = new Map<string, string>();

    for (const [sourceHeader, targetField] of Object.entries(rawMap)) {
      if (typeof sourceHeader !== "string" || typeof targetField !== "string") {
        continue;
      }
      const trimmedTarget = targetField.trim();
      if (!trimmedTarget) {
        continue;
      }
      if (!allowedTargets.has(trimmedTarget)) {
        throw new BadRequestException(
          `Unknown target field "${trimmedTarget}" for report type ${datasetType}.`,
        );
      }
      const prevHeader = usedTargets.get(trimmedTarget);
      if (prevHeader && prevHeader !== sourceHeader) {
        throw new BadRequestException(
          `Columns "${prevHeader}" and "${sourceHeader}" cannot both map to "${trimmedTarget}".`,
        );
      }
      usedTargets.set(trimmedTarget, sourceHeader);
      cleaned[sourceHeader] = trimmedTarget;
    }

    return cleaned;
  }

  private async findDuplicateFileWarning(
    organizationId: string,
    datasetType: DatasetType,
    fileHash: string,
    excludeJobId?: string,
  ): Promise<ImportUploadInspection["duplicateFileWarning"]> {
    const prisma = this.prismaService.getClient();
    const existing = await prisma.importJob.findFirst({
      where: {
        organizationId,
        datasetType,
        fileHash,
        ...(excludeJobId ? { id: { not: excludeJobId } } : {}),
        status: {
          in: ["QUEUED", "PROCESSING", "COMPLETED", "COMPLETED_WITH_ERRORS"],
        },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        fileName: true,
        createdAt: true,
      },
    });

    if (!existing) {
      return null;
    }

    return {
      existingJobId: existing.id,
      fileName: existing.fileName,
      createdAt: existing.createdAt.toISOString(),
    };
  }

  private async loadSavedMapForDataset(
    organizationId: string,
    datasetType: DatasetType,
    importMappingId?: string,
  ): Promise<{ id: string; columnMap: Record<string, string> } | null> {
    const prisma = this.prismaService.getClient();
    if (importMappingId) {
      const explicit = await prisma.importMapping.findFirst({
        where: { id: importMappingId, organizationId },
      });
      if (!explicit) {
        throw new NotFoundException("Saved import mapping not found.");
      }
      return {
        id: explicit.id,
        columnMap: (explicit.columnMapJson ?? {}) as Record<string, string>,
      };
    }

    const defaultMap = await prisma.importMapping.findFirst({
      where: { organizationId, datasetType, isDefault: true },
      orderBy: { updatedAt: "desc" },
    });
    if (!defaultMap) {
      return null;
    }
    return {
      id: defaultMap.id,
      columnMap: (defaultMap.columnMapJson ?? {}) as Record<string, string>,
    };
  }

  async uploadImport(
    authContext: AuthenticatedContext,
    file: UploadedSpreadsheetFile | undefined,
    dto: UploadImportDto,
    meta: RequestMeta,
  ): Promise<ImportUploadInspection> {
    const validated = this.validateUploadedFile(file);
    const datasetType: DatasetType = dto.datasetType ?? "INVENTORY_SNAPSHOT";
    let parsed;
    try {
      parsed = await parseTabularBuffer(
        validated.buffer,
        validated.fileName,
        dto.sheetName,
        datasetType,
      );
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : "Unable to parse uploaded spreadsheet.",
      );
    }

    const fileHash = createHash("sha256")
      .update(validated.buffer)
      .digest("hex");
    const previewRows = parsed.rows.slice(0, 15).map((r) => r.raw);

    const savedMap = await this.loadSavedMapForDataset(
      authContext.organizationId,
      datasetType,
    );
    const { suggestions, requiresAmbiguousConfirmation } =
      suggestColumnMappings(
        datasetType,
        parsed.headers,
        previewRows,
        savedMap?.columnMap,
      );

    const initialMap: Record<string, string> = {};
    for (const s of suggestions) {
      if (s.targetField) {
        initialMap[s.sourceHeader] = s.targetField;
      }
    }

    const prisma = this.prismaService.getClient();
    const createdJob = await prisma.$transaction(async (tx) => {
      let sourceSystemId: string | null = null;
      const trimmedSourceName = dto.sourceSystemName?.trim() || null;
      if (trimmedSourceName || dto.sourceSystemType) {
        const sourceCode = deriveSourceSystemCode(
          dto.sourceSystemType,
          trimmedSourceName,
        );
        const sourceSystem = await tx.sourceSystem.upsert({
          where: {
            organizationId_code: {
              organizationId: authContext.organizationId,
              code: sourceCode,
            },
          },
          update: {
            ...(trimmedSourceName ? { name: trimmedSourceName } : {}),
            ...(dto.sourceSystemType ? { type: dto.sourceSystemType } : {}),
          },
          create: {
            organizationId: authContext.organizationId,
            code: sourceCode,
            name: trimmedSourceName ?? dto.sourceSystemType ?? "File Upload",
            type: dto.sourceSystemType ?? "FILE_UPLOAD",
            isActive: true,
          },
        });
        sourceSystemId = sourceSystem.id;
      }

      const job = await tx.importJob.create({
        data: {
          organizationId: authContext.organizationId,
          uploadedByUserId: authContext.userId,
          sourceSystemId,
          importMappingId: savedMap?.id ?? null,
          datasetType,
          fileName: validated.fileName,
          fileSizeBytes: validated.buffer.length,
          fileHash,
          sheetName: parsed.selectedSheet,
          sourceSystemName: trimmedSourceName,
          columnMapJson: initialMap,
          status: "PENDING_CONFIRMATION",
          totalRows: parsed.rows.length,
        },
      });

      await tx.importFilePayload.create({
        data: {
          organizationId: authContext.organizationId,
          importJobId: job.id,
          mimeType: validated.mimeType,
          contentBytes: Uint8Array.from(validated.buffer),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "IMPORT_FILE_UPLOADED",
          entityType: "ImportJob",
          entityId: job.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            fileName: validated.fileName,
            datasetType,
            totalRows: parsed.rows.length,
            sheetCount: parsed.sheets.length,
          },
        },
      });

      return job;
    });

    const duplicateFileWarning = await this.findDuplicateFileWarning(
      authContext.organizationId,
      datasetType,
      fileHash,
      createdJob.id,
    );

    return {
      importJob: serializeImportJob(createdJob),
      sheets: parsed.sheets,
      selectedSheet: parsed.selectedSheet,
      sheetChoiceReason: parsed.sheetChoiceReason,
      headers: parsed.headers,
      previewRows,
      suggestions,
      requiresAmbiguousConfirmation,
      duplicateFileWarning,
    };
  }

  async analyzeImport(
    authContext: AuthenticatedContext,
    id: string,
    dto: AnalyzeImportDto,
  ): Promise<ImportUploadInspection> {
    const prisma = this.prismaService.getClient();
    const job = await prisma.importJob.findFirst({
      where: { id, organizationId: authContext.organizationId },
      include: { filePayload: true },
    });

    if (!job || !job.filePayload) {
      throw new NotFoundException("Import job or uploaded file payload not found.");
    }

    const datasetType = dto.datasetType ?? job.datasetType;
    const requestedSheet = dto.sheetName ?? job.sheetName ?? undefined;
    let parsed;
    try {
      parsed = await parseTabularBuffer(
        Buffer.from(job.filePayload.contentBytes),
        job.fileName,
        requestedSheet,
        datasetType,
      );
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : "Unable to parse selected worksheet.",
      );
    }

    const previewRows = parsed.rows.slice(0, 15).map((r) => r.raw);

    let savedColumnMap: Record<string, string> | undefined;
    let importMappingId: string | null = job.importMappingId;
    if (dto.importMappingId) {
      const loaded = await this.loadSavedMapForDataset(
        authContext.organizationId,
        datasetType,
        dto.importMappingId,
      );
      if (loaded) {
        savedColumnMap = loaded.columnMap;
        importMappingId = loaded.id;
      }
    } else if (dto.columnMap) {
      savedColumnMap = this.sanitizeColumnMap(datasetType, dto.columnMap);
    } else if (!dto.datasetType && job.columnMapJson && !dto.sheetName) {
      savedColumnMap = job.columnMapJson as Record<string, string>;
    } else {
      const defaultMap = await this.loadSavedMapForDataset(
        authContext.organizationId,
        datasetType,
      );
      if (defaultMap) {
        savedColumnMap = defaultMap.columnMap;
        importMappingId = defaultMap.id;
      }
    }

    // Check intrinsic header ambiguity alongside chosen/saved mapping.
    const baseline = suggestColumnMappings(datasetType, parsed.headers, previewRows);
    const { suggestions, requiresAmbiguousConfirmation } =
      suggestColumnMappings(
        datasetType,
        parsed.headers,
        previewRows,
        savedColumnMap,
      );

    // Keep AMBIGUOUS flag visible if baseline matched ambiguously and wasn't explicitly overridden via dto.columnMap/importMappingId.
    const mergedRequiresConfirmation =
      requiresAmbiguousConfirmation ||
      (!dto.columnMap &&
        !dto.importMappingId &&
        baseline.requiresAmbiguousConfirmation);

    const nextColumnMap: Record<string, string> = {};
    for (const s of suggestions) {
      if (s.targetField) {
        nextColumnMap[s.sourceHeader] = s.targetField;
      }
    }

    let updatedJob = job;
    if (job.status === "PENDING_CONFIRMATION" || job.status === "FAILED") {
      updatedJob = await prisma.importJob.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: job.id,
          },
        },
        data: {
          datasetType,
          sheetName: parsed.selectedSheet,
          importMappingId,
          sourceSystemName:
            dto.sourceSystemName !== undefined
              ? dto.sourceSystemName.trim() || null
              : job.sourceSystemName,
          totalRows: parsed.rows.length,
          columnMapJson: nextColumnMap,
        },
        include: { filePayload: true },
      });
    }

    const duplicateFileWarning = await this.findDuplicateFileWarning(
      authContext.organizationId,
      datasetType,
      job.fileHash,
      job.id,
    );

    return {
      importJob: serializeImportJob(updatedJob),
      sheets: parsed.sheets,
      selectedSheet: parsed.selectedSheet,
      sheetChoiceReason: parsed.sheetChoiceReason,
      headers: parsed.headers,
      previewRows,
      suggestions,
      requiresAmbiguousConfirmation: mergedRequiresConfirmation,
      duplicateFileWarning,
    };
  }

  async validateImport(
    authContext: AuthenticatedContext,
    id: string,
    dto: ValidateImportDto,
  ): Promise<ImportValidationResult> {
    const prisma = this.prismaService.getClient();
    const job = await prisma.importJob.findFirst({
      where: { id, organizationId: authContext.organizationId },
      include: { filePayload: true, sourceSystem: true },
    });

    if (!job || !job.filePayload) {
      throw new NotFoundException("Import job or uploaded file payload not found.");
    }

    const parsed = await parseTabularBuffer(
      Buffer.from(job.filePayload.contentBytes),
      job.fileName,
      dto.sheetName ?? job.sheetName ?? undefined,
      dto.datasetType ?? job.datasetType,
    );

    const columnMap = this.sanitizeColumnMap(dto.datasetType, dto.columnMap);
    const snapshotAt = dto.snapshotAt
      ? new Date(dto.snapshotAt)
      : (job.snapshotAt ?? job.createdAt);
    const sourceSystemCode = deriveSourceSystemCode(
      dto.sourceSystemType,
      dto.sourceSystemName ?? job.sourceSystemName,
    );

    const validation = await validateImportDataset({
      prisma,
      organizationId: authContext.organizationId,
      importJobId: job.id,
      datasetType: dto.datasetType,
      rows: parsed.rows,
      columnMap,
      snapshotAt,
      sourceSystemCode,
      fileHash: job.fileHash,
    });

    return validation.summary;
  }

  async confirmImport(
    authContext: AuthenticatedContext,
    id: string,
    dto: ConfirmImportDto,
    meta: RequestMeta,
  ): Promise<ImportJobSummary> {
    const prisma = this.prismaService.getClient();
    const job = await prisma.importJob.findFirst({
      where: { id, organizationId: authContext.organizationId },
      include: { filePayload: true },
    });

    if (!job || !job.filePayload) {
      throw new NotFoundException("Import job or uploaded file payload not found.");
    }

    if (job.status === "QUEUED" || job.status === "PROCESSING") {
      throw new ConflictException(
        `Import job is already ${job.status.toLowerCase()}.`,
      );
    }

    const parsed = await parseTabularBuffer(
      Buffer.from(job.filePayload.contentBytes),
      job.fileName,
      dto.sheetName ?? job.sheetName ?? undefined,
      job.datasetType,
    );

    if (parsed.rows.length === 0) {
      throw new BadRequestException(
        "The selected file or sheet contains zero data rows.",
      );
    }

    const columnMap = this.sanitizeColumnMap(dto.datasetType, dto.columnMap);

    // Check required mappings before queuing
    const mappedTargets = new Set(Object.values(columnMap));
    const missingRequired = DATASET_SPECS[dto.datasetType].fields
      .filter((f) => f.required && !mappedTargets.has(f.key))
      .map((f) => f.label);

    if (missingRequired.length > 0) {
      throw new BadRequestException(
        `Required column mappings missing: ${missingRequired.join(", ")}.`,
      );
    }

    // Two columns feeding one field is always a mistake: one silently wins and
    // the other column's values are thrown away. Refuse rather than guess.
    const duplicateTargets = findDuplicateTargetMappings(
      dto.datasetType,
      columnMap,
    );
    if (duplicateTargets.length > 0) {
      const detail = duplicateTargets
        .map(
          (d) =>
            `"${d.targetLabel}" is mapped from ${d.sourceHeaders.map((h) => `"${h}"`).join(" and ")}`,
        )
        .join("; ");
      throw new BadRequestException(
        `Each field can come from only one column, but ${detail}. Set the extra column to "Ignore / Unmapped" and try again.`,
      );
    }

    // Require explicit user confirmation whenever ambiguous column headers exist.
    const autoCheck = suggestColumnMappings(
      dto.datasetType,
      parsed.headers,
      parsed.rows.slice(0, 5).map((r) => r.raw),
    );
    const hasAmbiguousInFile = autoCheck.suggestions.some(
      (s) => s.confidence === "AMBIGUOUS" && Boolean(columnMap[s.sourceHeader]),
    );
    if (hasAmbiguousInFile && !dto.confirmAmbiguousMappings) {
      throw new BadRequestException(
        "Ambiguous column mappings detected. Please confirm that the mapped ambiguous columns are accurate.",
      );
    }

    const snapshotAt = dto.snapshotAt
      ? new Date(dto.snapshotAt)
      : (job.snapshotAt ?? job.createdAt);
    const sourceSystemName =
      dto.sourceSystemName?.trim() || job.sourceSystemName || null;

    const queuedJob = await prisma.$transaction(async (tx) => {
      let sourceSystemId = job.sourceSystemId;
      if (sourceSystemName || dto.sourceSystemType) {
        const sourceCode = deriveSourceSystemCode(
          dto.sourceSystemType,
          sourceSystemName,
        );
        const sourceSystem = await tx.sourceSystem.upsert({
          where: {
            organizationId_code: {
              organizationId: authContext.organizationId,
              code: sourceCode,
            },
          },
          update: {
            ...(sourceSystemName ? { name: sourceSystemName } : {}),
            ...(dto.sourceSystemType ? { type: dto.sourceSystemType } : {}),
          },
          create: {
            organizationId: authContext.organizationId,
            code: sourceCode,
            name: sourceSystemName ?? dto.sourceSystemType ?? "File Upload",
            type: dto.sourceSystemType ?? "FILE_UPLOAD",
            isActive: true,
          },
        });
        sourceSystemId = sourceSystem.id;
      }

      let savedMappingId = job.importMappingId;
      if (dto.saveMappingName?.trim()) {
        const mappingName = dto.saveMappingName.trim();
        if (dto.saveMappingAsDefault) {
          await tx.importMapping.updateMany({
            where: {
              organizationId: authContext.organizationId,
              datasetType: dto.datasetType,
              isDefault: true,
            },
            data: { isDefault: false },
          });
        }
        const saved = await tx.importMapping.upsert({
          where: {
            organizationId_datasetType_name: {
              organizationId: authContext.organizationId,
              datasetType: dto.datasetType,
              name: mappingName,
            },
          },
          update: {
            sourceSystemId,
            columnMapJson: columnMap,
            isDefault: Boolean(dto.saveMappingAsDefault),
          },
          create: {
            organizationId: authContext.organizationId,
            sourceSystemId,
            name: mappingName,
            datasetType: dto.datasetType,
            columnMapJson: columnMap,
            isDefault: Boolean(dto.saveMappingAsDefault),
          },
        });
        savedMappingId = saved.id;
      }

      const updated = await tx.importJob.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: job.id,
          },
        },
        data: {
          datasetType: dto.datasetType,
          sheetName: parsed.selectedSheet,
          sourceSystemId,
          sourceSystemName,
          importMappingId: savedMappingId,
          snapshotAt,
          columnMapJson: columnMap,
          status: "QUEUED",
          totalRows: parsed.rows.length,
          errorMessage: null,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "IMPORT_JOB_CONFIRMED",
          entityType: "ImportJob",
          entityId: job.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            datasetType: dto.datasetType,
            sheetName: parsed.selectedSheet,
            totalRows: parsed.rows.length,
            confirmAmbiguousMappings: Boolean(dto.confirmAmbiguousMappings),
          },
        },
      });

      return updated;
    });

    const enqueued = await this.importQueueService.enqueueIfAvailable(
      {
        organizationId: authContext.organizationId,
        importJobId: queuedJob.id,
      },
      {
        rowCount: parsed.rows.length,
        forceAsync: dto.forceAsync,
        processSync: dto.processSync,
      },
    );

    if (enqueued) {
      return serializeImportJob(queuedJob);
    }

    const finished = await executeImportJob({
      prisma,
      organizationId: authContext.organizationId,
      importJobId: queuedJob.id,
    });

    await this.runAgentsForImport(
      authContext.organizationId,
      queuedJob.id,
      authContext.userId,
    );

    return serializeImportJob(finished);
  }

  /**
   * Runs the agents over the new rows. Waits for them up to a limit, so a normal upload
   * is fully reflected when the page moves on, while a very large one carries on in the
   * background instead of timing out the request.
   * Never throws: the imported rows are already persisted, so a failing agent is shown in
   * the AI Operations Centre rather than surfaced as a failed import.
   */
  async runAgentsForImport(
    organizationId: string,
    importJobId: string,
    userId: string,
  ): Promise<void> {
    const refresh = refreshDerivedDataAfterImport({
      prisma: this.prismaService.getClient(),
      organizationId,
      importJobId,
      triggeredByUserId: userId,
      log: (message) => {
        this.logger.error(`Post-import refresh (${importJobId}): ${message}`);
      },
    }).catch((error: unknown) => {
      this.logger.error(
        `Post-import refresh threw for import ${importJobId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, REFRESH_WAIT_MS);
    });
    await Promise.race([refresh, limit]);
    clearTimeout(timer);
  }

  /**
   * Proposes a field for each column the deterministic matcher could not
   * place, using the column name and a few of its values. Suggestions are
   * validated against the dataset's real field list and still need
   * confirming, so a bad guess costs a dropdown change, never bad data.
   */
  async suggestUnmappedColumns(
    authContext: AuthenticatedContext,
    id: string,
    dto: SuggestColumnsDto,
  ): Promise<{ suggestions: AssistedMapping[]; available: boolean }> {
    const prisma = this.prismaService.getClient();
    const job = await prisma.importJob.findFirst({
      where: { id, organizationId: authContext.organizationId },
      include: { filePayload: true },
    });
    if (!job?.filePayload) {
      throw new NotFoundException("Import job or uploaded file payload not found.");
    }

    const datasetType = dto.datasetType ?? job.datasetType;
    const parsed = await parseTabularBuffer(
      Buffer.from(job.filePayload.contentBytes),
      job.fileName,
      dto.sheetName ?? job.sheetName ?? undefined,
      datasetType,
    );

    const wanted = new Set(dto.headers);
    const unknownColumns = parsed.headers
      .filter((h) => wanted.has(h))
      .map((header) => ({
        header,
        sampleValues: parsed.rows
          .slice(0, 8)
          .map((r) => r.raw[header] ?? "")
          .filter((v) => v !== "")
          .slice(0, 3),
      }));

    const suggestions = await suggestUnknownColumnMappings({
      datasetType,
      unknownColumns,
      log: (message) => {
        this.logger.warn(message);
      },
    });
    return {
      suggestions,
      available: (process.env.LLM_PROVIDER ?? "").toLowerCase() === "gemini",
    };
  }

  /**
   * Says in plain words what happened to an uploaded file, and groups the
   * row-level codes into reasons with a fix for each.
   *
   * The counts come straight from the job and the issue log; nothing is
   * recomputed here. `replacedRows` is not a column on the job, so it is
   * counted from the `SALES_ROW_REPLACED` warnings the runner wrote.
   */
  async explainImport(
    authContext: AuthenticatedContext,
    id: string,
  ): Promise<ImportExplanation> {
    const prisma = this.prismaService.getClient();
    const organizationId = authContext.organizationId;

    const job = await prisma.importJob.findFirst({
      where: { id, organizationId },
      select: {
        status: true,
        totalRows: true,
        validRows: true,
        errorRows: true,
        warningRows: true,
        duplicateRows: true,
        unmappedSkuRows: true,
        unmappedWarehouseRows: true,
        errorMessage: true,
      },
    });
    if (!job) {
      throw new NotFoundException("Import job not found.");
    }

    const grouped = await prisma.dataQualityIssue.groupBy({
      by: ["errorCode", "severity", "field"],
      where: { organizationId, importJobId: id },
      _count: { _all: true },
      _min: { rowNumber: true },
    });

    // One real message per code, so the plain-English reading can be checked
    // against what the engine actually said.
    const samples = new Map<string, string>();
    if (grouped.length > 0) {
      const sampleRows = await prisma.dataQualityIssue.findMany({
        where: {
          organizationId,
          importJobId: id,
          errorCode: { in: [...new Set(grouped.map((g) => g.errorCode))] },
        },
        select: { errorCode: true, message: true },
        distinct: ["errorCode"],
      });
      for (const row of sampleRows) {
        samples.set(row.errorCode, row.message);
      }
    }

    const reasons: ImportIssueGroup[] = grouped
      .map((g) => ({
        code: g.errorCode,
        severity: g.severity as "ERROR" | "WARNING",
        field: g.field,
        rowCount: g._count._all,
        sampleMessage: samples.get(g.errorCode) ?? null,
        ...explainImportIssue(g.errorCode),
      }))
      // Errors before warnings, then the biggest group first: the reason that
      // cost the most rows is the one worth fixing.
      .sort((a, b) => {
        if (a.severity !== b.severity) return a.severity === "ERROR" ? -1 : 1;
        return b.rowCount - a.rowCount;
      });

    const replacedRows = grouped
      .filter((g) => g.errorCode === "SALES_ROW_REPLACED")
      .reduce((sum, g) => sum + g._count._all, 0);

    return {
      verdict: explainImportOutcome({ ...job, replacedRows }),
      reasons,
    };
  }

  /**
   * Deletes an import and every row it wrote, so a file uploaded by mistake
   * stops counting towards stock and demand. One transaction, so the job and
   * its data never go out of step.
   */
  async deleteImport(
    authContext: AuthenticatedContext,
    id: string,
    meta: RequestMeta,
  ): Promise<{ deleted: true; id: string; removed: Record<string, number> }> {
    const prisma = this.prismaService.getClient();
    const organizationId = authContext.organizationId;

    const job = await prisma.importJob.findFirst({
      where: { id, organizationId },
      select: { id: true, fileName: true, datasetType: true, status: true },
    });
    if (!job) {
      throw new NotFoundException("Import job not found.");
    }
    if (job.status === "PROCESSING") {
      throw new ConflictException(
        "This import is still processing. Wait for it to finish before deleting it.",
      );
    }

    const removed = await prisma.$transaction(
      async (tx) => {
        const scope = { organizationId, importJobId: id };
        // Snapshot items hang off snapshots, so clear them first.
        const snapshots = await tx.inventorySnapshot.findMany({
          where: scope,
          select: { id: true },
        });
        const snapshotIds = snapshots.map((s) => s.id);
        const snapshotItems = snapshotIds.length
          ? await tx.inventorySnapshotItem.deleteMany({
              where: { organizationId, snapshotId: { in: snapshotIds } },
            })
          : { count: 0 };

        const counts = {
          salesDaily: (await tx.salesDaily.deleteMany({ where: scope })).count,
          inventorySnapshotItems: snapshotItems.count,
          inventorySnapshots: (await tx.inventorySnapshot.deleteMany({ where: scope })).count,
          dataQualityIssues: (await tx.dataQualityIssue.deleteMany({ where: scope })).count,
          rawImportRecords: (await tx.rawImportRecord.deleteMany({ where: scope })).count,
        };

        await tx.importJob.delete({
          where: { organizationId_id: { organizationId, id } },
        });

        await tx.auditLog.create({
          data: {
            organizationId,
            actorUserId: authContext.userId,
            action: "IMPORT_JOB_DELETED",
            entityType: "ImportJob",
            entityId: id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadataJson: {
              fileName: job.fileName,
              datasetType: job.datasetType,
              previousStatus: job.status,
              ...counts,
            },
          },
        });

        return counts;
      },
      { timeout: 120_000, maxWait: 30_000 },
    );

    return { deleted: true, id, removed };
  }

  async retryImport(
    authContext: AuthenticatedContext,
    id: string,
    meta: RequestMeta,
    processSync?: boolean,
  ): Promise<ImportJobSummary> {
    const prisma = this.prismaService.getClient();
    const job = await prisma.importJob.findFirst({
      where: { id, organizationId: authContext.organizationId },
      include: { filePayload: true },
    });

    if (!job || !job.filePayload) {
      throw new NotFoundException("Import job or uploaded file payload not found.");
    }

    if (job.status === "PROCESSING") {
      throw new ConflictException("Import job is currently processing.");
    }

    if (!job.columnMapJson) {
      throw new BadRequestException(
        "Import job has not been mapped and confirmed yet.",
      );
    }

    const queued = await prisma.$transaction(async (tx) => {
      const updated = await tx.importJob.update({
        where: {
          organizationId_id: {
            organizationId: authContext.organizationId,
            id: job.id,
          },
        },
        data: {
          status: "QUEUED",
          errorMessage: null,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "IMPORT_JOB_RETRIED",
          entityType: "ImportJob",
          entityId: job.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            previousStatus: job.status,
            datasetType: job.datasetType,
          },
        },
      });

      return updated;
    });

    const enqueued = await this.importQueueService.enqueueIfAvailable(
      {
        organizationId: authContext.organizationId,
        importJobId: queued.id,
      },
      {
        rowCount: job.totalRows,
        processSync,
      },
    );

    if (enqueued) {
      return serializeImportJob(queued);
    }

    const finished = await executeImportJob({
      prisma,
      organizationId: authContext.organizationId,
      importJobId: queued.id,
    });

    await this.runAgentsForImport(
      authContext.organizationId,
      queued.id,
      authContext.userId,
    );

    return serializeImportJob(finished);
  }

  async listImports(
    authContext: AuthenticatedContext,
    query: ImportListQueryDto,
  ): Promise<PaginatedResult<ImportJobSummary>> {
    const prisma = this.prismaService.getClient();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const search = query.search?.trim();

    const where = {
      organizationId: authContext.organizationId,
      ...(query.datasetType ? { datasetType: query.datasetType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { fileName: { contains: search, mode: "insensitive" as const } },
              {
                sourceSystemName: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    };

    const sortOrder = query.sortOrder ?? "desc";
    const orderBy =
      query.sortBy === "fileName"
        ? { fileName: sortOrder }
        : query.sortBy === "status"
          ? { status: sortOrder }
          : { createdAt: sortOrder };

    const [total, rows] = await Promise.all([
      prisma.importJob.count({ where }),
      prisma.importJob.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map(serializeImportJob),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getImportJob(
    authContext: AuthenticatedContext,
    id: string,
  ): Promise<ImportJobSummary> {
    const prisma = this.prismaService.getClient();
    const job = await prisma.importJob.findFirst({
      where: { id, organizationId: authContext.organizationId },
    });
    if (!job) {
      throw new NotFoundException("Import job not found.");
    }
    return serializeImportJob(job);
  }

  async listIssues(
    authContext: AuthenticatedContext,
    id: string,
    query: IssueListQueryDto,
  ): Promise<PaginatedResult<ImportIssueItem>> {
    const prisma = this.prismaService.getClient();
    const exists = await prisma.importJob.findFirst({
      where: { id, organizationId: authContext.organizationId },
      select: { id: true },
    });
    if (!exists) {
      throw new NotFoundException("Import job not found.");
    }

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const where = {
      organizationId: authContext.organizationId,
      importJobId: id,
      ...(query.severity ? { severity: query.severity } : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.dataQualityIssue.count({ where }),
      prisma.dataQualityIssue.findMany({
        where,
        orderBy: [{ rowNumber: "asc" }, { createdAt: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        rowNumber: row.rowNumber,
        field: row.field,
        severity: row.severity,
        errorCode: row.errorCode,
        message: row.message,
        rawPayloadJson: (row.rawPayloadJson ?? null) as Record<
          string,
          unknown
        > | null,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async exportFailedRowsCsv(
    authContext: AuthenticatedContext,
    id: string,
    includeWarnings = false,
  ): Promise<{ fileName: string; csv: string }> {
    const prisma = this.prismaService.getClient();
    const job = await prisma.importJob.findFirst({
      where: { id, organizationId: authContext.organizationId },
      select: { id: true, fileName: true },
    });
    if (!job) {
      throw new NotFoundException("Import job not found.");
    }

    const issues = await prisma.dataQualityIssue.findMany({
      where: {
        organizationId: authContext.organizationId,
        importJobId: id,
        ...(includeWarnings ? {} : { severity: "ERROR" }),
      },
      orderBy: [{ rowNumber: "asc" }, { createdAt: "asc" }],
    });

    const grouped = new Map<
      string,
      {
        rowNumber: number | null;
        severity: string;
        errorCodes: string[];
        messages: string[];
        raw: Record<string, unknown>;
      }
    >();
    const rawHeaderSet = new Set<string>();

    for (const issue of issues) {
      const key =
        issue.rowNumber !== null ? `row:${String(issue.rowNumber)}` : `file:${issue.id}`;
      const rawObj =
        issue.rawPayloadJson && typeof issue.rawPayloadJson === "object"
          ? (issue.rawPayloadJson as Record<string, unknown>)
          : {};
      for (const col of Object.keys(rawObj)) {
        rawHeaderSet.add(col);
      }

      const current = grouped.get(key);
      if (!current) {
        grouped.set(key, {
          rowNumber: issue.rowNumber,
          severity: issue.severity,
          errorCodes: [issue.errorCode],
          messages: [issue.message],
          raw: rawObj,
        });
      } else {
        if (issue.severity === "ERROR") {
          current.severity = "ERROR";
        }
        if (!current.errorCodes.includes(issue.errorCode)) {
          current.errorCodes.push(issue.errorCode);
        }
        current.messages.push(issue.message);
      }
    }

    const rawHeaders = Array.from(rawHeaderSet);
    const csvHeaders = [
      "rowNumber",
      "severity",
      "errorCodes",
      "errorMessages",
      ...rawHeaders,
    ];
    const lines: string[] = [csvHeaders.map(escapeCsvCell).join(",")];

    for (const entry of grouped.values()) {
      const rowCells = [
        entry.rowNumber ?? "",
        entry.severity,
        entry.errorCodes.join(" | "),
        entry.messages.join(" | "),
        ...rawHeaders.map((h) => entry.raw[h] ?? ""),
      ];
      lines.push(rowCells.map(escapeCsvCell).join(","));
    }

    const baseName = path.basename(job.fileName, path.extname(job.fileName));
    return {
      fileName: `${baseName}-failed-rows.csv`,
      csv: `${lines.join("\r\n")}\r\n`,
    };
  }

  async listSavedMappings(
    authContext: AuthenticatedContext,
    datasetType?: DatasetType,
  ): Promise<SavedImportMappingItem[]> {
    const prisma = this.prismaService.getClient();
    const rows = await prisma.importMapping.findMany({
      where: {
        organizationId: authContext.organizationId,
        ...(datasetType ? { datasetType } : {}),
      },
      include: {
        sourceSystem: {
          select: { type: true },
        },
      },
      orderBy: [{ datasetType: "asc" }, { isDefault: "desc" }, { name: "asc" }],
    });

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      datasetType: row.datasetType,
      sourceSystemType: row.sourceSystem?.type ?? null,
      columnMapJson: (row.columnMapJson ?? {}) as Record<string, string>,
      isDefault: row.isDefault,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createSavedMapping(
    authContext: AuthenticatedContext,
    dto: CreateSavedMappingDto,
    meta: RequestMeta,
  ): Promise<SavedImportMappingItem> {
    const prisma = this.prismaService.getClient();
    const cleanedMap = this.sanitizeColumnMap(dto.datasetType, dto.columnMap);
    const trimmedName = dto.name.trim();

    const saved = await prisma.$transaction(async (tx) => {
      let sourceSystemId: string | null = null;
      if (dto.sourceSystemType || dto.sourceSystemName?.trim()) {
        const sourceCode = deriveSourceSystemCode(
          dto.sourceSystemType,
          dto.sourceSystemName,
        );
        const ss = await tx.sourceSystem.upsert({
          where: {
            organizationId_code: {
              organizationId: authContext.organizationId,
              code: sourceCode,
            },
          },
          update: {},
          create: {
            organizationId: authContext.organizationId,
            code: sourceCode,
            name: dto.sourceSystemName?.trim() ?? dto.sourceSystemType ?? "File Upload",
            type: dto.sourceSystemType ?? "FILE_UPLOAD",
            isActive: true,
          },
        });
        sourceSystemId = ss.id;
      }

      if (dto.isDefault) {
        await tx.importMapping.updateMany({
          where: {
            organizationId: authContext.organizationId,
            datasetType: dto.datasetType,
            isDefault: true,
          },
          data: { isDefault: false },
        });
      }

      const row = await tx.importMapping.upsert({
        where: {
          organizationId_datasetType_name: {
            organizationId: authContext.organizationId,
            datasetType: dto.datasetType,
            name: trimmedName,
          },
        },
        update: {
          sourceSystemId,
          columnMapJson: cleanedMap,
          isDefault: Boolean(dto.isDefault),
        },
        create: {
          organizationId: authContext.organizationId,
          sourceSystemId,
          name: trimmedName,
          datasetType: dto.datasetType,
          columnMapJson: cleanedMap,
          isDefault: Boolean(dto.isDefault),
        },
        include: {
          sourceSystem: { select: { type: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: authContext.organizationId,
          actorUserId: authContext.userId,
          action: "IMPORT_MAPPING_SAVED",
          entityType: "ImportMapping",
          entityId: row.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadataJson: {
            name: row.name,
            datasetType: row.datasetType,
            isDefault: row.isDefault,
          },
        },
      });

      return row;
    });

    return {
      id: saved.id,
      name: saved.name,
      datasetType: saved.datasetType,
      sourceSystemType: saved.sourceSystem?.type ?? null,
      columnMapJson: (saved.columnMapJson ?? {}) as Record<string, string>,
      isDefault: saved.isDefault,
      createdAt: saved.createdAt.toISOString(),
    };
  }
}
