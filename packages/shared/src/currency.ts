import { DEFAULT_CURRENCY_CODE, DEFAULT_TIMEZONE } from "./constants.js";

/**
 * Formats monetary amounts without coercing missing (`null`) values to zero.
 */
export function formatCurrencyAmount(
  amount: number | null | undefined,
  currencyCode: string = DEFAULT_CURRENCY_CODE,
  locale: string = "en-IN",
): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "Unavailable";
  }

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currencyCode,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Formats a UTC ISO timestamp in the organization's configured timezone.
 */
export function formatOrgTimestamp(
  isoTimestamp: string | Date,
  timezone: string = DEFAULT_TIMEZONE,
): string {
  const date = typeof isoTimestamp === "string" ? new Date(isoTimestamp) : isoTimestamp;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
