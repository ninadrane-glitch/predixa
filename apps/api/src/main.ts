import "reflect-metadata";
import { Logger, RequestMethod, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser from "cookie-parser";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module.js";
import { GlobalExceptionFilter } from "./common/http-exception.filter.js";
import { StructuredLogger } from "./common/structured-logger.js";

function parseAllowedCorsOrigins(): string | string[] {
  const isProd = process.env.NODE_ENV === "production";
  const raw = process.env.CORS_ORIGIN?.trim() ?? "";

  if (isProd) {
    if (!raw || raw === "*") {
      throw new Error(
        "Security configuration error: CORS_ORIGIN must be explicitly set (non-wildcard) in production.",
      );
    }
  }

  const effective = raw || "http://localhost:3000";
  const list = effective
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return list.length === 1 ? list[0]! : list;
}

async function bootstrap(): Promise<void> {
  const logger = new StructuredLogger();
  const app = await NestFactory.create(AppModule, { logger });

  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter.getInstance() as {
    disable?(setting: string): void;
    set?(setting: string, val: unknown): void;
  };
  instance.disable?.("x-powered-by");
  if (process.env.TRUST_PROXY === "true") {
    instance.set?.("trust proxy", 1);
  }

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    if (process.env.NODE_ENV === "production") {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    }
    next();
  });

  app.use(cookieParser());
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.setGlobalPrefix("api/v1", {
    exclude: [
      { path: "health", method: RequestMethod.GET },
      { path: "ready", method: RequestMethod.GET },
    ],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableCors({
    origin: parseAllowedCorsOrigins(),
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
    exposedHeaders: ["Content-Disposition"],
  });

  // Managed hosts (Railway, Render, Fly) inject PORT; honour API_PORT first for
  // self-hosted/dev, then the platform's PORT, then the local default.
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? 3001);
  const host = process.env.API_HOST ?? "0.0.0.0";

  await app.listen(port, host);
  Logger.log(
    `API listening on http://${host}:${String(port)} (health: /health, ready: /ready)`,
    "Bootstrap",
  );
}

void bootstrap();
