import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { HealthResponse, ReadinessResponse } from "@aii/shared";
import { Public } from "../auth/auth.decorators.js";
import { ReadinessService } from "./readiness.service.js";

@Public()
@Controller()
export class HealthController {
  constructor(
    @Inject(ReadinessService)
    private readonly readinessService: ReadinessService,
  ) {}

  @Get("health")
  getHealth(): HealthResponse {
    return {
      status: "ok",
      service: "api",
      environment: process.env.NODE_ENV ?? "development",
      timestamp: new Date().toISOString(),
    };
  }

  @Get("ready")
  async getReady(): Promise<ReadinessResponse> {
    const result = await this.readinessService.checkReadiness();
    if (result.status !== "ready") {
      throw new ServiceUnavailableException(result);
    }
    return result;
  }
}
