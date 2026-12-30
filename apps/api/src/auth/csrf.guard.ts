import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AUTH_COOKIE_NAMES, CSRF_HEADER_NAME } from "@aii/shared";
import { SKIP_CSRF_KEY } from "./auth.decorators.js";
import type { RequestWithAuth } from "./auth.types.js";
import { timingSafeEqualStrings } from "./crypto.util.js";

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();

    if (SAFE_HTTP_METHODS.has(request.method.toUpperCase())) {
      return true;
    }

    const skipCsrf = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skipCsrf) {
      return true;
    }

    const authHeader = request.headers.authorization;
    const hasBearerToken =
      typeof authHeader === "string" && authHeader.startsWith("Bearer ");
    const hasAuthCookies = Boolean(
      request.cookies?.[AUTH_COOKIE_NAMES.ACCESS] ||
        request.cookies?.[AUTH_COOKIE_NAMES.REFRESH],
    );

    // Pure Bearer-token requests without auth cookies are not ambient browser credentials.
    if (hasBearerToken && !hasAuthCookies) {
      return true;
    }

    const csrfCookie = request.cookies?.[AUTH_COOKIE_NAMES.CSRF];
    const headerValue = request.headers[CSRF_HEADER_NAME];
    const csrfHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;

    if (
      !csrfCookie ||
      !csrfHeader ||
      !timingSafeEqualStrings(csrfCookie, csrfHeader)
    ) {
      throw new ForbiddenException("Invalid or missing CSRF token.");
    }

    return true;
  }
}
