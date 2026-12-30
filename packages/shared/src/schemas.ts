import { z } from "zod";
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_EXCESS_COVER_DAYS,
  DEFAULT_MIN_HISTORY_DAYS,
  DEFAULT_REVIEW_PERIOD_DAYS,
  DEFAULT_SAFETY_STOCK_DAYS,
  DEFAULT_SLOW_MOVING_WINDOW_DAYS,
  DEFAULT_TIMEZONE,
} from "./constants.js";
import {
  COST_BASES,
  DATASET_TYPES,
  ORG_ROLES,
  PO_STATUSES,
  SAFETY_STOCK_METHODS,
  SALES_CHANNELS,
  SKU_BANDS,
  WAREHOUSE_BANDS,
} from "./enums.js";

const nonNegativeIntNullable = z.number().int().min(0).nullable();

export const StockBucketsSchema = z.object({
  onHandQty: nonNegativeIntNullable,
  reservedQty: nonNegativeIntNullable,
  damagedQty: nonNegativeIntNullable,
  blockedQty: nonNegativeIntNullable,
  availableQty: nonNegativeIntNullable,
  inTransitQty: nonNegativeIntNullable,
});

export const OrganizationSettingsSchema = z.object({
  currencyCode: z.string().trim().length(3).toUpperCase().default(DEFAULT_CURRENCY_CODE),
  timezone: z.string().trim().min(1).default(DEFAULT_TIMEZONE),
  minHistoryDaysForForecast: z.number().int().min(7).max(90).default(DEFAULT_MIN_HISTORY_DAYS),
  defaultSafetyStockDays: z.number().int().min(0).max(90).default(DEFAULT_SAFETY_STOCK_DAYS),
  defaultReviewPeriodDays: z.number().int().min(1).max(60).default(DEFAULT_REVIEW_PERIOD_DAYS),
  excessCoverDaysThreshold: z.number().int().min(30).max(365).default(DEFAULT_EXCESS_COVER_DAYS),
  slowMovingWindowDays: z.number().int().min(14).max(365).default(DEFAULT_SLOW_MOVING_WINDOW_DAYS),
});

export const DatasetTypeSchema = z.enum(DATASET_TYPES);
export const PoStatusSchema = z.enum(PO_STATUSES);
export const OrgRoleSchema = z.enum(ORG_ROLES);

export const RegisterSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(10, "Password must be at least 10 characters").max(128),
  fullName: z.string().trim().min(2).max(120),
  organizationName: z.string().trim().min(2).max(120),
  currencyCode: z.string().trim().length(3).toUpperCase().default(DEFAULT_CURRENCY_CODE),
  timezone: z.string().trim().min(1).max(64).default(DEFAULT_TIMEZONE),
});

export const LoginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
  organizationId: z.string().uuid().optional(),
});

export const ForgotPasswordSchema = z.object({
  email: z.string().trim().email().max(255),
});

export const ResetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z.string().min(10, "Password must be at least 10 characters").max(128),
});

export const CreateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  currencyCode: z.string().trim().length(3).toUpperCase().default(DEFAULT_CURRENCY_CODE),
  timezone: z.string().trim().min(1).max(64).default(DEFAULT_TIMEZONE),
});

export const SwitchOrganizationSchema = z.object({
  organizationId: z.string().uuid(),
});

export const CreateInvitationSchema = z.object({
  email: z.string().trim().email().max(255),
  role: OrgRoleSchema.refine((role) => role !== "OWNER", {
    message: "Invitations cannot directly assign OWNER role.",
  }),
});

export const AcceptInvitationSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export const ContactInquirySchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name.").max(120),
  workEmail: z.string().trim().email("Please enter a valid work email.").max(255),
  companyName: z.string().trim().min(2, "Please enter your company name.").max(120),
  phone: z.string().trim().max(32).optional(),
  topic: z.string().trim().max(80).optional(),
  message: z
    .string()
    .trim()
    .min(10, "Please share at least 10 characters about your inquiry.")
    .max(2000),
  website: z.string().max(200).optional(),
});

export const DemoRequestSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name.").max(120),
  workEmail: z.string().trim().email("Please enter a valid work email.").max(255),
  companyName: z.string().trim().min(2, "Please enter your brand or company name.").max(120),
  phone: z.string().trim().max(32).optional(),
  warehouseBand: z.enum(WAREHOUSE_BANDS),
  skuBand: z.enum(SKU_BANDS),
  primaryChallenge: z.string().trim().max(500).optional(),
  message: z.string().trim().max(2000).optional(),
  website: z.string().max(200).optional(),
});

export const OnboardingBusinessProfileSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  industry: z.string().trim().min(2).max(80),
  currencyCode: z.string().trim().length(3).toUpperCase().default(DEFAULT_CURRENCY_CODE),
  timezone: z.string().trim().min(1).max(64).default(DEFAULT_TIMEZONE),
});

export const OnboardingWarehouseSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(40).toUpperCase(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  address: z.string().trim().max(300).optional(),
});

export const OnboardingSupplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(40).toUpperCase(),
  skuCode: z.string().trim().max(64).optional(),
  defaultLeadTimeDays: z.number().int().min(1).max(365).nullable().optional(),
});

export const OnboardingPlanningSchema = z.object({
  defaultReviewPeriodDays: z.number().int().min(1).max(60),
  targetStockCoverageDays: z.number().int().min(7).max(365),
  defaultSafetyStockDays: z.number().int().min(0).max(90),
  safetyStockMethod: z.enum(SAFETY_STOCK_METHODS),
});

export const OnboardingSaveSchema = z.object({
  onboardingStep: z.number().int().min(1).max(6),
  businessProfile: OnboardingBusinessProfileSchema.optional(),
  salesChannels: z.array(z.enum(SALES_CHANNELS)).optional(),
  warehouses: z.array(OnboardingWarehouseSchema).optional(),
  suppliers: z.array(OnboardingSupplierSchema).optional(),
  planningPreferences: OnboardingPlanningSchema.optional(),
});

export const ProductFormSchema = z.object({
  productCode: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(160),
  brand: z.string().trim().max(100).optional(),
  description: z.string().trim().max(500).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const SkuFormSchema = z.object({
  skuCode: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(160),
  productId: z.string().uuid().nullable().optional(),
  variant: z.string().trim().max(100).optional(),
  uom: z.string().trim().min(1).max(24).default("UNIT"),
  barcode: z.string().trim().max(64).optional(),
  costBasis: z.enum(COST_BASES).nullable().optional(),
  unitCost: z.number().min(0).nullable().optional(),
  sellingPrice: z.number().min(0).nullable().optional(),
  currencyCode: z.string().trim().length(3).toUpperCase().default(DEFAULT_CURRENCY_CODE),
  safetyStockDays: z.number().int().min(0).max(180).nullable().optional(),
  reorderHorizonDays: z.number().int().min(1).max(365).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const WarehouseFormSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  address: z.string().trim().max(300).optional(),
  timezone: z.string().trim().max(64).optional(),
  notes: z.string().trim().max(500).optional(),
  isFulfillmentEnabled: z.boolean().default(true),
  isActive: z.boolean().default(true),
});

export const SupplierFormSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(140),
  contactPerson: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().email().max(255).or(z.literal("")).optional(),
  phone: z.string().trim().max(32).optional(),
  address: z.string().trim().max(300).optional(),
  paymentTerms: z.string().trim().max(120).optional(),
  currencyCode: z.string().trim().length(3).toUpperCase().default(DEFAULT_CURRENCY_CODE),
  defaultLeadTimeDays: z.number().int().min(1).max(365).nullable().optional(),
  defaultMoqUnits: z.number().int().min(1).nullable().optional(),
  minOrderValue: z.number().min(0).nullable().optional(),
  moqNotes: z.string().trim().max(300).optional(),
  isActive: z.boolean().default(true),
});

export const SupplierSkuMappingSchema = z.object({
  skuId: z.string().uuid(),
  supplierSkuRef: z.string().trim().max(80).optional(),
  unitCost: z.number().min(0).nullable().optional(),
  currencyCode: z.string().trim().length(3).toUpperCase().default(DEFAULT_CURRENCY_CODE),
  moqUnits: z.number().int().min(1).nullable().optional(),
  orderMultiple: z.number().int().min(1).nullable().optional(),
  minOrderValue: z.number().min(0).nullable().optional(),
  leadTimeDays: z.number().int().min(1).max(365).nullable().optional(),
  isPrimary: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const UserProfileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
});

export type OrganizationSettingsInput = z.infer<typeof OrganizationSettingsSchema>;
export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type CreateOrganizationInput = z.infer<typeof CreateOrganizationSchema>;
export type CreateInvitationInput = z.infer<typeof CreateInvitationSchema>;
export type ContactInquiryInput = z.infer<typeof ContactInquirySchema>;
export type DemoRequestInput = z.infer<typeof DemoRequestSchema>;
