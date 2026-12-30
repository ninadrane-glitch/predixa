import { describe, expect, it } from "vitest";
import {
  createInChunks,
  importTransactionTimeoutMs,
} from "./import-runner.js";

describe("createInChunks", () => {
  it("splits a large insert into statements small enough to execute", () => {
    // 14,817 rows is the real sales export that failed; rawImportRecord has
    // ~14 columns, so one statement would bind ~207,000 parameters, far past
    // PostgreSQL's 65,535 limit.
    const rows = Array.from({ length: 14_817 }, (_, i) => i);
    const sizes: number[] = [];
    return createInChunks(rows, (chunk) => {
      sizes.push(chunk.length);
      return Promise.resolve({ count: chunk.length });
    }).then((written) => {
      expect(written).toBe(14_817);
      expect(sizes).toHaveLength(15);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(1_000);
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(14_817);
    });
  });

  it("writes every row exactly once, in order", async () => {
    const rows = Array.from({ length: 2_500 }, (_, i) => i);
    const seen: number[] = [];
    await createInChunks(rows, (chunk) => {
      seen.push(...chunk);
      return Promise.resolve({ count: chunk.length });
    });
    expect(seen).toEqual(rows);
  });

  it("returns the count the database reported, not the count offered", async () => {
    // createMany with skipDuplicates returns fewer than it was given; the
    // import relies on that difference to count duplicates.
    const rows = Array.from({ length: 1_500 }, (_, i) => i);
    const written = await createInChunks(rows, (chunk) =>
      Promise.resolve({ count: chunk.length - 1 }),
    );
    expect(written).toBe(1_498);
  });

  it("does nothing when there is nothing to write", async () => {
    let called = 0;
    const written = await createInChunks([], () => {
      called += 1;
      return Promise.resolve({ count: 0 });
    });
    expect(written).toBe(0);
    expect(called).toBe(0);
  });
});

describe("importTransactionTimeoutMs", () => {
  it("gives a small file a full minute, far above the 5s default that failed", () => {
    expect(importTransactionTimeoutMs(0)).toBe(60_000);
    expect(importTransactionTimeoutMs(100)).toBe(60_000);
  });

  it("scales with the row count for a large file", () => {
    // The 14,817-row import died at 9s; this budget is minutes, not seconds.
    expect(importTransactionTimeoutMs(14_817)).toBe(296_340);
    expect(importTransactionTimeoutMs(14_817)).toBeGreaterThan(9_019);
  });

  it("is capped so a runaway import cannot hold a transaction open forever", () => {
    expect(importTransactionTimeoutMs(10_000_000)).toBe(600_000);
  });

  it("never decreases as the file grows", () => {
    const counts = [0, 1_000, 5_000, 20_000, 50_000, 1_000_000];
    const budgets = counts.map(importTransactionTimeoutMs);
    expect(budgets).toEqual([...budgets].sort((a, b) => a - b));
  });
});
