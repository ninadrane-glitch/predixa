import "reflect-metadata";
import {
  BadRequestException,
  NotFoundException,
  PayloadTooLargeException,
} from "@nestjs/common";
import { MAX_UPLOAD_SIZE_BYTES, type OrgRole } from "@aii/shared";
import { describe, expect, it, vi } from "vitest";
import { ROLES_KEY } from "../auth/auth.decorators.js";
import type { AuthenticatedContext } from "../auth/auth.types.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import type { ImportQueueService } from "./import-queue.service.js";
import { ImportsController } from "./imports.controller.js";
import {
  ImportsService,
  type UploadedSpreadsheetFile,
} from "./imports.service.js";

const AUTH_CTX: AuthenticatedContext = {
  userId: "user-1",
  email: "manager@brand.in",
  fullName: "Manager",
  sessionId: "sess-1",
  organizationId: "org-a",
  role: "MANAGER",
  memberId: "mem-1",
};

const META = { ipAddress: "127.0.0.1", userAgent: "vitest" };

function buildMulterFile(
  overrides: Partial<UploadedSpreadsheetFile>,
): UploadedSpreadsheetFile {
  const buf = overrides.buffer ?? Buffer.from("sku\nA");
  return {
    originalname: "stock.csv",
    mimetype: "text/csv",
    size: buf.length,
    buffer: buf,
    ...overrides,
  };
}

describe("ImportsService & ImportsController security and validation", () => {
  const noOpQueue = {
    enqueueIfAvailable: vi.fn().mockResolvedValue(false),
  } as unknown as ImportQueueService;

  it("rejects unsupported extensions, empty files, oversized files, and fake XLSX headers", async () => {
    const service = new ImportsService(
      { getClient: () => ({}) } as unknown as PrismaService,
      noOpQueue,
    );

    await expect(
      service.uploadImport(
        AUTH_CTX,
        buildMulterFile({ originalname: "malware.exe" }),
        {},
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.uploadImport(
        AUTH_CTX,
        buildMulterFile({ originalname: "empty.csv", buffer: Buffer.alloc(0), size: 0 }),
        {},
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.uploadImport(
        AUTH_CTX,
        buildMulterFile({
          originalname: "too-big.csv",
          buffer: Buffer.alloc(MAX_UPLOAD_SIZE_BYTES + 10, 65),
          size: MAX_UPLOAD_SIZE_BYTES + 10,
        }),
        {},
        META,
      ),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);

    await expect(
      service.uploadImport(
        AUTH_CTX,
        buildMulterFile({
          originalname: "spoofed.xlsx",
          buffer: Buffer.from("<html>not really xlsx</html>", "utf8"),
        }),
        {},
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("blocks confirmImport until ambiguous column mappings are explicitly confirmed", async () => {
    const csvBuf = Buffer.from("SKU,Warehouse,Qty\nSERUM-1,BLR-01,25\n", "utf8");
    const prismaMock = {
      importJob: {
        findFirst: vi.fn().mockResolvedValue({
          id: "job-1",
          organizationId: "org-a",
          datasetType: "INVENTORY_SNAPSHOT",
          fileName: "ambiguous.csv",
          fileSizeBytes: csvBuf.length,
          fileHash: "abc",
          sheetName: null,
          sourceSystemName: null,
          sourceSystemId: null,
          importMappingId: null,
          snapshotAt: null,
          status: "PENDING_CONFIRMATION",
          totalRows: 1,
          createdAt: new Date(),
          filePayload: {
            contentBytes: Uint8Array.from(csvBuf),
          },
        }),
      },
    };

    const service = new ImportsService(
      { getClient: () => prismaMock } as unknown as PrismaService,
      noOpQueue,
    );

    await expect(
      service.confirmImport(
        AUTH_CTX,
        "job-1",
        {
          datasetType: "INVENTORY_SNAPSHOT",
          columnMap: {
            SKU: "skuCode",
            Warehouse: "warehouseCode",
            Qty: "onHandQty",
          },
          confirmAmbiguousMappings: false,
        },
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("queues job via BullMQ without running sync execution when enqueueIfAvailable returns true", async () => {
    const csvBuf = Buffer.from(
      "SKU Code,Warehouse Code,On Hand Qty\nSERUM-1,BLR-01,25\n",
      "utf8",
    );
    const updatedRow = {
      id: "job-queued",
      organizationId: "org-a",
      datasetType: "INVENTORY_SNAPSHOT",
      fileName: "clear.csv",
      fileSizeBytes: csvBuf.length,
      fileHash: "hash",
      sheetName: null,
      sourceSystemName: null,
      snapshotAt: new Date(),
      status: "QUEUED",
      totalRows: 1,
      validRows: 0,
      errorRows: 0,
      warningRows: 0,
      duplicateRows: 0,
      unmappedSkuRows: 0,
      unmappedWarehouseRows: 0,
      createdSnapshotsCount: 0,
      errorMessage: null,
      startedAt: null,
      completedAt: null,
      createdAt: new Date(),
    };

    const txMock = {
      sourceSystem: { upsert: vi.fn() },
      importMapping: { updateMany: vi.fn(), upsert: vi.fn() },
      importJob: { update: vi.fn().mockResolvedValue(updatedRow) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prismaMock = {
      importJob: {
        findFirst: vi.fn().mockResolvedValue({
          ...updatedRow,
          status: "PENDING_CONFIRMATION",
          sourceSystemId: null,
          importMappingId: null,
          filePayload: { contentBytes: Uint8Array.from(csvBuf) },
        }),
      },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => unknown) => cb(txMock)),
    };
    const enqueueSpy = vi.fn().mockResolvedValue(true);

    const service = new ImportsService(
      { getClient: () => prismaMock } as unknown as PrismaService,
      { enqueueIfAvailable: enqueueSpy } as unknown as ImportQueueService,
    );

    const res = await service.confirmImport(
      AUTH_CTX,
      "job-queued",
      {
        datasetType: "INVENTORY_SNAPSHOT",
        columnMap: {
          "SKU Code": "skuCode",
          "Warehouse Code": "warehouseCode",
          "On Hand Qty": "onHandQty",
        },
        forceAsync: true,
      },
      META,
    );

    expect(enqueueSpy).toHaveBeenCalledWith(
      { organizationId: "org-a", importJobId: "job-queued" },
      expect.objectContaining({ rowCount: 1, forceAsync: true }),
    );
    expect(res.status).toBe("QUEUED");
  });

  it("enforces organizationId filtering and groups row errors in failed-rows CSV export", async () => {
    const prismaMock = {
      importJob: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: "job-a", fileName: "sales.xlsx" }),
      },
      dataQualityIssue: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "i1",
            rowNumber: 3,
            severity: "ERROR",
            errorCode: "UNKNOWN_SKU",
            message: 'SKU "NOPE" not found.',
            rawPayloadJson: { SKU: "NOPE", Units: "-5" },
          },
          {
            id: "i2",
            rowNumber: 3,
            severity: "ERROR",
            errorCode: "INVALID_INT",
            message: 'Negative integer "-5"',
            rawPayloadJson: { SKU: "NOPE", Units: "-5" },
          },
        ]),
      },
    };

    const service = new ImportsService(
      { getClient: () => prismaMock } as unknown as PrismaService,
      noOpQueue,
    );

    await expect(
      service.getImportJob(AUTH_CTX, "job-from-org-b"),
    ).rejects.toBeInstanceOf(NotFoundException);

    const exported = await service.exportFailedRowsCsv(AUTH_CTX, "job-a", false);
    expect(exported.fileName).toBe("sales-failed-rows.csv");
    expect(exported.csv).toContain("rowNumber,severity,errorCodes,errorMessages,SKU,Units");
    expect(exported.csv).toContain("3,ERROR,UNKNOWN_SKU | INVALID_INT");
  });

  it("requires OWNER, ADMIN, or MANAGER role metadata on mutating endpoints", () => {
    const mutatingHandlers: Array<keyof ImportsController> = [
      "uploadImport",
      "analyzeImport",
      "validateImport",
      "confirmImport",
      "retryImport",
      "createMapping",
    ];

    for (const methodName of mutatingHandlers) {
      const roles = Reflect.getMetadata(
        ROLES_KEY,
        ImportsController.prototype[methodName],
      ) as OrgRole[] | undefined;
      expect(roles).toEqual(["OWNER", "ADMIN", "MANAGER"]);
    }
  });
});
