import { Transform } from "class-transformer";
import { IsArray, IsBoolean, IsIn, IsOptional, IsUUID } from "class-validator";
import {
  STOCK_MATRIX_BUCKETS,
  type StockMatrixBucket,
  type StockMatrixGrouping,
} from "@aii/database/stock-matrix";

const STOCK_MATRIX_GROUPINGS = ["GROUPED", "WAREHOUSE"] as const;

export class StockMatrixQueryDto {
  @IsOptional()
  @IsIn(STOCK_MATRIX_BUCKETS)
  bucket?: StockMatrixBucket;

  @IsOptional()
  @IsIn(STOCK_MATRIX_GROUPINGS)
  grouping?: StockMatrixGrouping;

  /** Comma-separated warehouse ids, or repeated query parameters. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value === "string") {
      return value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
    }
    return undefined;
  })
  @IsArray()
  @IsUUID("4", { each: true })
  warehouseIds?: string[];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === "true")
  @IsBoolean()
  includeEmptyWarehouses?: boolean;
}
