/**
 * Shared field, label and button styling for the auth screens
 * (sign in, register, forgot/reset password).
 *
 * Mobile notes, which are the reason these are centralised:
 *
 * - `text-base` (16px) below `sm`: iOS Safari zooms the whole page when a
 *   focused input renders under 16px, which throws the user out of the
 *   layout mid-form. It steps down to 14px from `sm` up, where that
 *   behaviour does not apply.
 * - `min-h-11` (44px) on inputs and `min-h-12` (48px) on the submit button
 *   meet the minimum comfortable touch target.
 * - Colours come from the theme tokens, never raw palette classes, so the
 *   auth screens match the rest of the app in both themes.
 */

export const authFieldClass =
  "mt-1.5 w-full min-h-11 rounded-lg border border-(--border-strong) bg-(--surface) px-3.5 py-2.5 " +
  "text-base sm:text-sm text-(--foreground) transition-[border-color,box-shadow] duration-150 " +
  "placeholder:text-(--foreground-subtle) hover:border-(--accent-primary-border) " +
  "focus:border-(--accent-primary) focus:outline-none " +
  "focus:shadow-[0_0_0_3px_var(--accent-primary-soft)]";

export const authLabelClass =
  "block text-sm font-medium text-(--foreground-muted)";

export const authSubmitClass =
  "w-full min-h-12 rounded-lg bg-(--accent-primary) px-4 py-3 text-base font-medium text-white " +
  "transition-[background-color,transform] duration-150 hover:bg-(--accent-primary-hover) " +
  "active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 " +
  "disabled:active:scale-100 sm:text-sm";

/**
 * Links in the auth screens. `inline-flex` + `min-h-11` gives a 44px touch
 * target while still sitting inline in a sentence; the negative margin keeps
 * the extra padding from shifting the surrounding layout.
 */
const authLinkBase =
  "-mx-2 inline-flex min-h-11 items-center rounded-md px-2 py-2 " +
  "transition-colors duration-150 focus:outline-none " +
  "focus-visible:shadow-[0_0_0_3px_var(--accent-primary-soft)]";

export const authInlineLinkClass =
  `${authLinkBase} font-medium text-(--accent-primary) hover:text-(--accent-primary-hover)`;

export const authMutedLinkClass =
  `${authLinkBase} text-(--foreground-muted) hover:text-(--foreground)`;

export const authErrorClass =
  "mt-4 rounded-lg border border-(--danger) bg-(--danger-soft) px-3 py-2.5 text-sm text-(--foreground)";
