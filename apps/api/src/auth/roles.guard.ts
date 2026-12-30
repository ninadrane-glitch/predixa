import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { OrgRole } from "@aii/shared";
import { ROLES_KEY } from "./auth.decorators.js";
import type { RequestWithAuth } from "./auth.types.js";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowedRoles = this.reflector.getAllAndOverride<OrgRole[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!allowedRoles || allowedRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const currentRole = request.authContext?.role;

    if (!currentRole || !allowedRoles.includes(currentRole)) {
      throw new ForbiddenException(
        "You do not have sufficient organization role permissions for this action.",
      );
    }

    return true;
  }
}
