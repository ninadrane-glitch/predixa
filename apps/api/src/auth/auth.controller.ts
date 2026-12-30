import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { AUTH_COOKIE_NAMES, type AuthUserProfile } from "@aii/shared";
import type { Response } from "express";
import { CurrentAuth, Public, SkipCsrf } from "./auth.decorators.js";
import { RateLimit } from "../common/rate-limit.guard.js";
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  UpdateProfileDto,
} from "./auth.dto.js";
import { AuthService } from "./auth.service.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "./auth.types.js";
import { clearAuthCookies, setAuthCookies, setCsrfCookie } from "./cookie.util.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller("auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Public()
  @Get("csrf")
  getCsrf(@Req() req: RequestWithAuth, @Res({ passthrough: true }) res: Response) {
    const existing = req.cookies?.[AUTH_COOKIE_NAMES.CSRF];
    const csrfToken = setCsrfCookie(res, existing);
    return { csrfToken };
  }

  @Public()
  @SkipCsrf()
  @RateLimit({ limit: 15, windowSeconds: 60, keyPrefix: "auth-register" })
  @Post("register")
  async register(
    @Body() dto: RegisterDto,
    @Req() req: RequestWithAuth,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthUserProfile; csrfToken: string }> {
    const session = await this.authService.register(dto, extractMeta(req));
    const csrfToken = setAuthCookies(
      res,
      session.accessToken,
      session.refreshToken,
      req.cookies?.[AUTH_COOKIE_NAMES.CSRF],
    );
    return { user: session.profile, csrfToken };
  }

  @Public()
  @SkipCsrf()
  @RateLimit({ limit: 20, windowSeconds: 60, keyPrefix: "auth-login" })
  @HttpCode(HttpStatus.OK)
  @Post("login")
  async login(
    @Body() dto: LoginDto,
    @Req() req: RequestWithAuth,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthUserProfile; csrfToken: string }> {
    const session = await this.authService.login(dto, extractMeta(req));
    const csrfToken = setAuthCookies(
      res,
      session.accessToken,
      session.refreshToken,
      req.cookies?.[AUTH_COOKIE_NAMES.CSRF],
    );
    return { user: session.profile, csrfToken };
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post("refresh")
  async refresh(
    @Req() req: RequestWithAuth,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthUserProfile; csrfToken: string }> {
    try {
      const session = await this.authService.refreshSession(
        req.cookies?.[AUTH_COOKIE_NAMES.REFRESH],
        extractMeta(req),
      );
      const csrfToken = setAuthCookies(
        res,
        session.accessToken,
        session.refreshToken,
        req.cookies?.[AUTH_COOKIE_NAMES.CSRF],
      );
      return { user: session.profile, csrfToken };
    } catch (error) {
      clearAuthCookies(res);
      throw error;
    }
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post("logout")
  async logout(
    @Req() req: RequestWithAuth,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ loggedOut: true }> {
    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === "string" && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : undefined;

    await this.authService.logout(
      req.cookies?.[AUTH_COOKIE_NAMES.REFRESH],
      req.cookies?.[AUTH_COOKIE_NAMES.ACCESS] ?? bearerToken,
      extractMeta(req),
    );
    clearAuthCookies(res);
    return { loggedOut: true };
  }

  @Public()
  @SkipCsrf()
  @RateLimit({ limit: 10, windowSeconds: 300, keyPrefix: "auth-forgot-password" })
  @HttpCode(HttpStatus.OK)
  @Post("forgot-password")
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.authService.forgotPassword(dto, extractMeta(req));
  }

  @Public()
  @SkipCsrf()
  @RateLimit({ limit: 10, windowSeconds: 300, keyPrefix: "auth-reset-password" })
  @HttpCode(HttpStatus.OK)
  @Post("reset-password")
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.authService.resetPassword(dto, extractMeta(req));
  }

  @Get("me")
  async me(
    @CurrentAuth() authContext: AuthenticatedContext,
  ): Promise<{ user: AuthUserProfile }> {
    const user = await this.authService.getMe(authContext);
    return { user };
  }

  @Patch("me")
  async updateMe(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: UpdateProfileDto,
    @Req() req: RequestWithAuth,
  ): Promise<{ user: AuthUserProfile }> {
    const user = await this.authService.updateProfile(
      authContext,
      dto.fullName,
      extractMeta(req),
    );
    return { user };
  }
}
