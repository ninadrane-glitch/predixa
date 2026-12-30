export const CALCULATION_ENGINE_VERSION = "2026.12.1";
export const DEFAULT_CURRENCY_CODE = "INR";
export const DEFAULT_TIMEZONE = "Asia/Kolkata";

export const DEFAULT_MIN_HISTORY_DAYS = 14;
export const UNAVAILABLE_HISTORY_THRESHOLD_DAYS = 7;
export const DEFAULT_SAFETY_STOCK_DAYS = 7;
export const DEFAULT_REVIEW_PERIOD_DAYS = 7;
export const DEFAULT_EXCESS_COVER_DAYS = 90;
export const DEFAULT_SLOW_MOVING_WINDOW_DAYS = 60;

export const QUEUE_NAMES = {
  IMPORT_PROCESS: "import.process",
  CALCULATION_RUN: "calculation.run",
  DEAD_LETTER: "dead.letter",
} as const;

export const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_UPLOAD_ROWS = 50_000;
export const MAX_UPLOAD_COLUMNS = 100;
export const ALLOWED_UPLOAD_EXTENSIONS = [".xlsx", ".csv"] as const;

export const AUTH_COOKIE_NAMES = {
  ACCESS: "aii_access",
  REFRESH: "aii_refresh",
  CSRF: "aii_csrf",
} as const;

export const CSRF_HEADER_NAME = "x-csrf-token";
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 14 * 24 * 60 * 60;
export const INVITATION_TTL_HOURS = 72;
export const PASSWORD_RESET_TTL_MINUTES = 30;
