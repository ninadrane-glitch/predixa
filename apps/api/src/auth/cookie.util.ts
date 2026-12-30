import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTH_COOKIE_NAMES,
  REFRESH_TOKEN_TTL_SECONDS,
} from "@aii/shared";
import type { Response } from "express";
import { generateOpaqueToken } from "./crypto.util.js";

function isSecureCookieEnvironment(): boolean {
  return process.env.NODE_ENV === "production";
}

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  existingCsrfToken?: string,
): string {
  const secure = isSecureCookieEnvironment();
  const csrfToken = existingCsrfToken || generateOpaqueToken(32);

  res.cookie(AUTH_COOKIE_NAMES.ACCESS, accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
  });

  res.cookie(AUTH_COOKIE_NAMES.REFRESH, refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/api/v1/auth",
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
  });

  res.cookie(AUTH_COOKIE_NAMES.CSRF, csrfToken, {
    httpOnly: false,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
  });

  return csrfToken;
}

export function setCsrfCookie(res: Response, token?: string): string {
  const csrfToken = token || generateOpaqueToken(32);
  res.cookie(AUTH_COOKIE_NAMES.CSRF, csrfToken, {
    httpOnly: false,
    sameSite: "lax",
    secure: isSecureCookieEnvironment(),
    path: "/",
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
  });
  return csrfToken;
}

export function clearAuthCookies(res: Response): void {
  const secure = isSecureCookieEnvironment();

  res.clearCookie(AUTH_COOKIE_NAMES.ACCESS, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
  });
  res.clearCookie(AUTH_COOKIE_NAMES.REFRESH, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/api/v1/auth",
  });
  res.clearCookie(AUTH_COOKIE_NAMES.CSRF, {
    httpOnly: false,
    sameSite: "lax",
    secure,
    path: "/",
  });
}
