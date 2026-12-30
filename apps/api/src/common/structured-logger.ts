import type { LoggerService } from "@nestjs/common";

const SENSITIVE_KEY_PATTERN =
  /(password|pass|token|secret|cookie|authorization|x-csrf-token|apikey|api_key|bearer|credential)/i;

export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.length > 24 && /^(eyJ|Bearer\s|sk-|AIza)/i.test(value)) {
      return "[REDACTED]";
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((v) => redactSensitiveValue(v, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

/**
 * Redacting logger formatting JSON records in production and concise lines in development.
 */
export class StructuredLogger implements LoggerService {
  private readonly isProd = process.env.NODE_ENV === "production";

  private emit(
    level: "info" | "warn" | "error" | "debug" | "verbose",
    message: unknown,
    context?: string,
    trace?: string,
  ) {
    const safeMsg =
      typeof message === "object"
        ? redactSensitiveValue(message)
        : redactSensitiveValue(String(message));

    if (this.isProd) {
      const payload: Record<string, unknown> = {
        ts: new Date().toISOString(),
        level,
        context: context ?? "App",
        message: safeMsg,
      };
      if (trace && level === "error") {
        payload.trace = trace.split("\n").slice(0, 8).join("\n");
      }
      const line = JSON.stringify(payload);
      if (level === "error") console.error(line);
      else if (level === "warn") console.warn(line);
      else console.log(line);
      return;
    }

    const prefix = context ? `[${context}]` : "";
    const text =
      typeof safeMsg === "string" ? safeMsg : JSON.stringify(safeMsg);
    if (level === "error") {
      console.error(`${prefix} ${text}`, trace ?? "");
    } else if (level === "warn") {
      console.warn(`${prefix} ${text}`);
    } else if (level === "info") {
      console.log(`${prefix} ${text}`);
    }
  }

  log(message: unknown, context?: string) {
    this.emit("info", message, context);
  }
  warn(message: unknown, context?: string) {
    this.emit("warn", message, context);
  }
  error(message: unknown, trace?: string, context?: string) {
    this.emit("error", message, context, trace);
  }
  debug(message: unknown, context?: string) {
    this.emit("debug", message, context);
  }
  verbose(message: unknown, context?: string) {
    this.emit("verbose", message, context);
  }
}
