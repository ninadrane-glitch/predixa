import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { AUTH_COOKIE_NAMES } from "@aii/shared";
import { PrismaService } from "../prisma/prisma.service.js";
import { IS_PUBLIC_KEY } from "./auth.decorators.js";
import type { AccessTokenPayload, RequestWithAuth } from "./auth.types.js";

@Injectable()
export class JwtTenantGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(JwtService) private readonly jwtService: JwtService,
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const token = this.extractAccessToken(request);
    if (!token) {
      throw new UnauthorizedException("Authentication required.");
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException("Invalid or expired access token.");
    }

    const prisma = this.prismaService.getClient();
    const now = new Date();

    const [user, session, membership] = await Promise.all([
      prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          fullName: true,
          isActive: true,
          tokenVersion: true,
        },
      }),
      prisma.refreshTokenSession.findUnique({
        where: { id: payload.sid },
        select: {
          id: true,
          userId: true,
          activeOrganizationId: true,
          revokedAt: true,
          expiresAt: true,
        },
      }),
      prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: payload.orgId,
            userId: payload.sub,
          },
        },
        select: {
          id: true,
          organizationId: true,
          role: true,
          isActive: true,
        },
      }),
    ]);

    if (!user || !user.isActive || user.tokenVersion !== payload.tv) {
      throw new UnauthorizedException("User account is inactive or token invalidated.");
    }

    if (
      !session ||
      session.userId !== user.id ||
      session.revokedAt !== null ||
      session.expiresAt <= now
    ) {
      throw new UnauthorizedException("Session has expired or been revoked.");
    }

    if (!membership || !membership.isActive) {
      throw new UnauthorizedException("Active organization membership is required.");
    }

    request.authContext = {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      sessionId: session.id,
      organizationId: membership.organizationId,
      role: membership.role,
      memberId: membership.id,
    };

    return true;
  }

  private extractAccessToken(request: RequestWithAuth): string | null {
    const cookieToken = request.cookies?.[AUTH_COOKIE_NAMES.ACCESS];
    if (cookieToken) {
      return cookieToken;
    }

    const authHeader = request.headers.authorization;
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      return authHeader.slice(7).trim();
    }

    return null;
  }
}
