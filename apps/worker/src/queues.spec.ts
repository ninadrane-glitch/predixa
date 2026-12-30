import { describe, expect, it } from "vitest";
import { buildRedisConnectionOptions } from "./queues.js";

describe("buildRedisConnectionOptions", () => {
  it("parses REDIS_URL and enforces maxRetriesPerRequest: null", () => {
    const config = buildRedisConnectionOptions({
      REDIS_URL: "redis://:secret@redis.internal:6380",
    });

    expect(config).toEqual({
      host: "redis.internal",
      port: 6380,
      password: "secret",
      username: undefined,
      maxRetriesPerRequest: null,
    });
  });

  it("falls back to REDIS_HOST and REDIS_PORT defaults", () => {
    const config = buildRedisConnectionOptions({});

    expect(config).toEqual({
      host: "localhost",
      port: 6379,
      maxRetriesPerRequest: null,
    });
  });
});
