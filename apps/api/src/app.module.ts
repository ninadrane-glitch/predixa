import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { JwtTenantGuard } from "./auth/auth.guard.js";
import { AgentsModule } from "./agents/agents.module.js";
import { AlertsModule } from "./alerts/alerts.module.js";
import { AssistantModule } from "./assistant/assistant.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CalculationsModule } from "./calculations/calculations.module.js";
import { CsrfGuard } from "./auth/csrf.guard.js";
import { RolesGuard } from "./auth/roles.guard.js";
import { CatalogModule } from "./catalog/catalog.module.js";
import { RateLimitGuard } from "./common/rate-limit.guard.js";
import { DashboardModule } from "./dashboard/dashboard.module.js";
import { ExcessInventoryModule } from "./excess-inventory/excess-inventory.module.js";
import { ForecastingModule } from "./forecasting/forecasting.module.js";
import { BriefModule } from "./brief/brief.module.js";
import { HealthModule } from "./health/health.module.js";
import { ImportsModule } from "./imports/imports.module.js";
import { OnboardingModule } from "./onboarding/onboarding.module.js";
import { OrganizationsModule } from "./organizations/organizations.module.js";
import { OutcomesModule } from "./outcomes/outcomes.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { PublicInquiriesModule } from "./public/public-inquiries.module.js";
import { PurchasePlanningModule } from "./purchase-planning/purchase-planning.module.js";
import { RecommendationsModule } from "./recommendations/recommendations.module.js";
import { ReconciliationModule } from "./reconciliation/reconciliation.module.js";
import { ReportsModule } from "./reports/reports.module.js";
import { DataReadinessModule } from "./readiness/data-readiness.module.js";
import { StockMatrixModule } from "./stock-matrix/stock-matrix.module.js";
import { SuppliersModule } from "./suppliers/suppliers.module.js";
import { WarehouseIntelligenceModule } from "./warehouse-intelligence/warehouse-intelligence.module.js";
import { WarehousesModule } from "./warehouses/warehouses.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [".env", "../../.env"],
    }),
    PrismaModule,
    AuthModule,
    OrganizationsModule,
    OnboardingModule,
    CatalogModule,
    WarehousesModule,
    SuppliersModule,
    StockMatrixModule,
    DataReadinessModule,
    ImportsModule,
    ReconciliationModule,
    CalculationsModule,
    ForecastingModule,
    WarehouseIntelligenceModule,
    PurchasePlanningModule,
    ExcessInventoryModule,
    RecommendationsModule,
    DashboardModule,
    OutcomesModule,
    AssistantModule,
    BriefModule,
    AlertsModule,
    AgentsModule,
    ReportsModule,
    PublicInquiriesModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtTenantGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
