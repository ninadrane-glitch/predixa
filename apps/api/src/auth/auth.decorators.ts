import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import type { OrgRole } from "@aii/shared";
import type { AuthenticatedContext, RequestWithAuth } from "./auth.types.js";

export const IS_PUBLIC_KEY = "aii:is_public";
export const SKIP_CSRF_KEY = "aii:skip_csrf";
export const ROLES_KEY = "aii:roles";

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);
export const Roles = (...roles: OrgRole[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedContext => {
    const request = ctx.switchToHttp().getRequest<RequestWithAuth>();
    if (!request.authContext) {
      throw new UnauthorizedException("Missing authenticated tenant context.");
    }
    return request.authContext;
  },
);
