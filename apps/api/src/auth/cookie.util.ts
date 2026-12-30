import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTH_COOKIE_NAMES,
  REFRESH_TOKEN_TTL_SECONDS,
} from "@aii/shared";
import type { Response } from "express";
import { generateOpaqueToken } from "./crypto.util.js";

// When the web app and the API are served from different sites (e.g. the web
// on *.vercel.app and the API on *.onrender.com), the browser only returns the
// auth cookies on cross-site requests if they are SameSite=None, which in turn
// requires Secure. Opt in with CROSS_SITE_COOKIES=true on the API host.
function isCrossSiteCookies(): boolean {
  return process.env.CROSS_SITE_COOKIES === "true";
}

function cookieSameSite(): "lax" | "none" {
  return isCrossSiteCookies() ? "none" : "lax";
}

function isSecureCookieEnvironment(): boolean {
  // SameSite=None mandates Secure; production is always Secure regardless.
  return process.env.NODE_ENV === "production" || isCrossSiteCookies();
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
    sameSite: cookieSameSite(),
    secure,
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
  });

  res.cookie(AUTH_COOKIE_NAMES.REFRESH, refreshToken, {
    httpOnly: true,
    sameSite: cookieSameSite(),
    secure,
    path: "/api/v1/auth",
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
  });

  res.cookie(AUTH_COOKIE_NAMES.CSRF, csrfToken, {
    httpOnly: false,
    sameSite: cookieSameSite(),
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
    sameSite: cookieSameSite(),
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
    sameSite: cookieSameSite(),
    secure,
    path: "/",
  });
  res.clearCookie(AUTH_COOKIE_NAMES.REFRESH, {
    httpOnly: true,
    sameSite: cookieSameSite(),
    secure,
    path: "/api/v1/auth",
  });
  res.clearCookie(AUTH_COOKIE_NAMES.CSRF, {
    httpOnly: false,
    sameSite: cookieSameSite(),
    secure,
    path: "/",
  });
}
