import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { ACCESS_TOKEN_TTL_SECONDS } from "@aii/shared";
import { AuthController } from "./auth.controller.js";
import { JwtTenantGuard } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import { CsrfGuard } from "./csrf.guard.js";
import { RolesGuard } from "./roles.guard.js";

@Module({
  imports: [
    ConfigModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const secret =
          configService.get<string>("AUTH_SECRET") ??
          (process.env.NODE_ENV === "production"
            ? undefined
            : "dev-insecure-fallback-secret-change-in-env");

        if (process.env.NODE_ENV === "production" && (!secret || secret.length < 32)) {
          throw new Error("AUTH_SECRET (32+ chars) is required in production.");
        }
        if (!secret) {
          throw new Error("AUTH_SECRET is required.");
        }

        return {
          secret,
          signOptions: {
            expiresIn: ACCESS_TOKEN_TTL_SECONDS,
          },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, CsrfGuard, JwtTenantGuard, RolesGuard],
  exports: [AuthService, JwtModule, CsrfGuard, JwtTenantGuard, RolesGuard],
})
export class AuthModule {}
