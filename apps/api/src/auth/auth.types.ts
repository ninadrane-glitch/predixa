import type { OrgRole } from "@aii/shared";
import type { Request } from "express";

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  orgId: string;
  tv: number;
}

export interface AuthenticatedContext {
  userId: string;
  email: string;
  fullName: string;
  sessionId: string;
  organizationId: string;
  role: OrgRole;
  memberId: string;
}

export interface RequestWithAuth extends Request {
  authContext?: AuthenticatedContext;
  cookies: Record<string, string | undefined>;
}

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}
