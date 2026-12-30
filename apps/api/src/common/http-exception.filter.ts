import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { redactSensitiveValue, StructuredLogger } from "./structured-logger.js";

/**
 * Normalizes HTTP and unexpected errors without exposing internal stack traces
 * or sensitive fields in production, while emitting structured logs & optional webhook alerts.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new StructuredLogger();

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<{
      status(code: number): { json(body: unknown): void };
    }>();
    const req = ctx.getRequest<{
      method?: string;
      url?: string;
      ip?: string;
      authContext?: { organizationId?: string; userId?: string };
    }>();

    const isHttp = exception instanceof HttpException;
    const status = isHttp
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    const rawBody = isHttp ? exception.getResponse() : null;
    const isProd = process.env.NODE_ENV === "production";

    if (status >= 500) {
      const errMsg =
        exception instanceof Error ? exception.message : String(exception);
      const errStack = exception instanceof Error ? exception.stack : undefined;
      this.logger.error(
        {
          method: req?.method,
          path: req?.url,
          status,
          organizationId: req?.authContext?.organizationId ?? null,
          userId: req?.authContext?.userId ?? null,
          error: errMsg,
        },
        errStack,
        "ExceptionFilter",
      );

      const hookUrl = process.env.ERROR_WEBHOOK_URL?.trim();
      if (hookUrl) {
        void fetch(hookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            redactSensitiveValue({
              service: "aii-api",
              timestamp: new Date().toISOString(),
              status,
              method: req?.method,
              path: req?.url,
              error: errMsg,
            }),
          ),
        }).catch(() => undefined);
      }
    }

    if (isHttp && typeof rawBody === "object" && rawBody !== null) {
      res.status(status).json(rawBody);
      return;
    }

    res.status(status).json({
      statusCode: status,
      message:
        isProd && status >= 500
          ? "Internal server error"
          : isHttp
            ? exception.message
            : exception instanceof Error
              ? exception.message
              : "Internal server error",
      timestamp: new Date().toISOString(),
    });
  }
}
