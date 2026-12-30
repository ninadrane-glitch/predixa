"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Counts a KPI up to its value once, on mount.
 *
 * This is a page-load animation, not an interaction one: the user sees it when
 * a dashboard opens, not dozens of times an hour, so it is cheap attention well
 * spent. It drives one number with rAF rather than animating layout.
 *
 * Both branches below settle the value from inside a rAF callback, never
 * synchronously in the effect body: that keeps the server and the first client
 * render identical (no hydration mismatch) and avoids the cascading render
 * react-hooks/set-state-in-effect warns about.
 */
export function AnimatedNumber({
  value,
  durationMs = 650,
  format,
}: {
  value: number;
  durationMs?: number;
  format?: (n: number) => string;
}) {
  const [shown, setShown] = useState(0);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function stop() {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    }

    if (reduced) {
      // Land on the figure immediately — reduced motion means no count-up.
      frame.current = requestAnimationFrame(() => setShown(value));
      return stop;
    }

    const start = performance.now();
    function tick(now: number) {
      const t = Math.min(1, (now - start) / durationMs);
      // Matches --ease-out: fast first, settling at the end.
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(value * eased);
      if (t < 1) frame.current = requestAnimationFrame(tick);
    }

    frame.current = requestAnimationFrame(tick);
    return stop;
  }, [value, durationMs]);

  // Only the final frame should show fractional noise from the easing.
  const display = Number.isInteger(value) ? Math.round(shown) : shown;
  return <>{format ? format(display) : display.toLocaleString("en-IN")}</>;
}
