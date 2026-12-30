import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from "@nestjs/common";
import {
  generateReportDataset,
  getDbOperationalMonitoring,
  REPORT_DEFINITIONS,
} from "@aii/database/reports";
import {
  QUEUE_NAMES,
  REPORT_TYPES,
  type OperationalMonitoringStatus,
  type ReportPreviewResponse,
  type ReportType,
} from "@aii/shared";
import { type ConnectionOptions, Queue } from "bullmq";
import ExcelJS from "exceljs";
import type { AuthenticatedContext, RequestMeta } from "../auth/auth.types.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  MonitoringQueryDto,
  ReportExportQueryDto,
  ReportPreviewQueryDto,
} from "./reports.dto.js";

function csvCell(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (
    str.includes(",") ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r")
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildRedisConnection(env: NodeJS.ProcessEnv): ConnectionOptions | null {
  if (!env.REDIS_URL?.trim() && !env.REDIS_HOST?.trim()) {
    return null;
  }
  if (env.REDIS_URL?.trim()) {
    const parsed = new URL(env.REDIS_URL.trim());
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 6379,
      password: parsed.password || undefined,
      username: parsed.username || undefined,
      maxRetriesPerRequest: null,
      connectTimeout: 1000,
    };
  }
  return {
    host: env.REDIS_HOST?.trim() || "localhost",
    port: Number(env.REDIS_PORT ?? 6379),
    maxRetriesPerRequest: null,
    connectTimeout: 1000,
  };
}

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  getDefinitions() {
    return REPORT_DEFINITIONS;
  }

  private assertValidReportType(raw: string): ReportType {
    const upper = raw.toUpperCase() as ReportType;
    if (!REPORT_TYPES.includes(upper)) {
      throw new BadRequestException(`Unsupported report type "${raw}".`);
    }
    return upper;
  }

  async preview(
    authContext: AuthenticatedContext,
    rawReportType: string,
    query: ReportPreviewQueryDto,
  ): Promise<ReportPreviewResponse> {
    const reportType = this.assertValidReportType(rawReportType);
    const prisma = this.prismaService.getClient();
    return generateReportDataset({
      prisma,
      organizationId: authContext.organizationId,
      reportType,
      filters: {
        warehouseId: query.warehouseId,
        skuId: query.skuId,
        startDate: query.startDate,
        endDate: query.endDate,
        status: query.status,
        page: query.page,
        pageSize: query.pageSize,
      },
    });
  }

  async exportReport(
    authContext: AuthenticatedContext,
    rawReportType: string,
    query: ReportExportQueryDto,
    meta: RequestMeta,
  ): Promise<{
    contentType: string;
    fileName: string;
    buffer: Buffer;
  }> {
    const reportType = this.assertValidReportType(rawReportType);
    const format = (query.format ?? "CSV").toUpperCase() as "CSV" | "XLSX";
    const prisma = this.prismaService.getClient();

    const dataset = await generateReportDataset({
      prisma,
      organizationId: authContext.organizationId,
      reportType,
      filters: {
        warehouseId: query.warehouseId,
        skuId: query.skuId,
        startDate: query.startDate,
        endDate: query.endDate,
        status: query.status,
        page: 1,
        pageSize: 500,
      },
    });

    await prisma.auditLog.create({
      data: {
        organizationId: authContext.organizationId,
        actorUserId: authContext.userId,
        action: "REPORT_EXPORTED",
        entityType: "Report",
        entityId: reportType,
        metadataJson: {
          reportType,
          format,
          rowCount: dataset.totalRows,
          filters: dataset.filtersApplied,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    const slugDate = dataset.generatedAt.slice(0, 10);
    if (format === "XLSX") {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "Predixa";
      workbook.created = new Date(dataset.generatedAt);
      const sheet = workbook.addWorksheet(dataset.title.slice(0, 31));

      sheet.addRow(["Report", dataset.title]);
      sheet.addRow(["Organization", dataset.organizationName]);
      sheet.addRow(["Generated At (UTC)", dataset.generatedAt]);
      sheet.addRow([
        "Currency / Timezone",
        `${dataset.currencyCode} (${dataset.timezone})`,
      ]);
      sheet.addRow([
        "Latest Inventory Snapshot",
        dataset.dataDates.latestInventorySnapshotAt ?? "Unavailable",
      ]);
      sheet.addRow([
        "Latest Sales Date",
        dataset.dataDates.latestSalesDate ?? "Unavailable",
      ]);
      sheet.addRow([
        "Last Calculation Run",
        dataset.dataDates.lastCalculationRunAt ?? "Unavailable",
      ]);
      sheet.addRow(["Filters", JSON.stringify(dataset.filtersApplied)]);
      sheet.addRow([]);

      const headerRow = sheet.addRow(dataset.columns.map((c) => c.label));
      headerRow.font = { bold: true };

      for (const row of dataset.rows) {
        sheet.addRow(
          dataset.columns.map((c) => {
            const val = row[c.key];
            return val === null || val === undefined ? "" : val;
          }),
        );
      }

      const arrayBuf = await workbook.xlsx.writeBuffer();
      return {
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        fileName: `${reportType.toLowerCase()}-${slugDate}.xlsx`,
        buffer: Buffer.from(arrayBuf),
      };
    }

    // RFC-4180 CSV with metadata header comments
    const lines: string[] = [
      `${csvCell("Report")},${csvCell(dataset.title)}`,
      `${csvCell("Organization")},${csvCell(dataset.organizationName)}`,
      `${csvCell("Generated At (UTC)")},${csvCell(dataset.generatedAt)}`,
      `${csvCell("Currency / Timezone")},${csvCell(`${dataset.currencyCode} (${dataset.timezone})`)}`,
      `${csvCell("Latest Inventory Snapshot")},${csvCell(dataset.dataDates.latestInventorySnapshotAt ?? "Unavailable")}`,
      `${csvCell("Latest Sales Date")},${csvCell(dataset.dataDates.latestSalesDate ?? "Unavailable")}`,
      `${csvCell("Filters")},${csvCell(JSON.stringify(dataset.filtersApplied))}`,
      "",
      dataset.columns.map((c) => csvCell(c.label)).join(","),
      ...dataset.rows.map((row) =>
        dataset.columns.map((c) => csvCell(row[c.key])).join(","),
      ),
    ];

    return {
      contentType: "text/csv; charset=utf-8",
      fileName: `${reportType.toLowerCase()}-${slugDate}.csv`,
      buffer: Buffer.from(lines.join("\r\n"), "utf8"),
    };
  }

  async getOperationalMonitoring(
    authContext: AuthenticatedContext,
    query: MonitoringQueryDto,
  ): Promise<OperationalMonitoringStatus> {
    const prisma = this.prismaService.getClient();
    const dbStats = await getDbOperationalMonitoring({
      prisma,
      organizationId: authContext.organizationId,
      staleHoursThreshold: query.staleHoursThreshold ?? 72,
    });

    const conn = buildRedisConnection(process.env);
    if (!conn) {
      return {
        ...dbStats,
        backgroundQueueHealth: {
          status: "UNAVAILABLE",
          queues: [],
          note: "Redis not configured in environment; background queues operate in synchronous API fallback mode.",
        },
      };
    }

    const queues: Queue[] = [];
    try {
      const queueNames = [
        QUEUE_NAMES.IMPORT_PROCESS,
        QUEUE_NAMES.CALCULATION_RUN,
      ];
      const probePromise = Promise.all(
        queueNames.map(async (qName) => {
          const q = new Queue(qName, { connection: conn });
          queues.push(q);
          const counts = await q.getJobCounts(
            "waiting",
            "active",
            "failed",
            "delayed",
          );
          return {
            name: qName,
            waiting: counts.waiting ?? 0,
            active: counts.active ?? 0,
            failed: counts.failed ?? 0,
            delayed: counts.delayed ?? 0,
          };
        }),
      );

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Redis monitoring probe timeout")), 1500),
      );
      const queueStats = await Promise.race([probePromise, timeoutPromise]);

      return {
        ...dbStats,
        backgroundQueueHealth: {
          status: "CONNECTED",
          queues: queueStats,
          note: "Redis/BullMQ queue counts retrieved live.",
        },
      };
    } catch (err) {
      this.logger.warn(
        `BullMQ queue inspection unavailable: ${err instanceof Error ? err.message : String(err)}`,
      );
      return {
        ...dbStats,
        backgroundQueueHealth: {
          status: "UNAVAILABLE",
          queues: [],
          note: "Unable to reach Redis/BullMQ queue metrics within 1.5s.",
        },
      };
    } finally {
      await Promise.all(queues.map((q) => q.close().catch(() => undefined)));
    }
  }
}
