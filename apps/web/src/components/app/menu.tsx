"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A dropdown menu that behaves the way people assume a dropdown behaves:
 * it closes when you click away, closes on Escape and returns focus to the
 * trigger, and scales in from the trigger rather than from its own centre.
 *
 * The panel stays mounted for the length of the exit transition so it fades
 * out instead of vanishing. Entry is handled by @starting-style in
 * globals.css, which avoids a mount-then-setState round trip.
 */

const EXIT_MS = 140;

export function Menu({
  label,
  trigger,
  children,
  panelClassName,
  align = "right",
  triggerClassName,
  triggerProps,
}: {
  /** Accessible name for the trigger. */
  label: string;
  /** Trigger contents. Receives nothing — render the label yourself. */
  trigger: ReactNode;
  /** Panel contents. Anything with role="menuitem" closes the menu on click. */
  children: ReactNode;
  panelClassName?: string;
  align?: "left" | "right";
  triggerClassName?: string;
  triggerProps?: Record<string, unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [exiting, setExiting] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelId = useId();

  const close = useCallback((returnFocus = false) => {
    setExiting(true);
    if (exitTimer.current) clearTimeout(exitTimer.current);
    exitTimer.current = setTimeout(() => {
      setOpen(false);
      setExiting(false);
    }, EXIT_MS);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!open || exiting) return;

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        close(true);
      }
    }
    // pointerdown rather than click, so the menu is already going away by the
    // time the click lands on whatever is underneath it.
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, exiting, close]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open && !exiting}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open && !exiting ? close() : setOpen(true))}
        className={triggerClassName}
        {...triggerProps}
      >
        {trigger}
      </button>

      {open && (
        <div
          id={panelId}
          role="menu"
          aria-label={label}
          data-state={exiting ? "closed" : "open"}
          style={{
            // Scale from the corner the panel hangs off, not from its middle.
            ["--popover-origin" as string]: align === "right" ? "top right" : "top left",
          }}
          className={cn(
            "popover-panel absolute z-50 mt-2 max-w-[calc(100vw-2rem)] rounded-xl border border-(--border) bg-(--surface) p-2",
            align === "right" ? "right-0" : "left-0",
            panelClassName,
          )}
          // Picking an item dismisses the menu, which is what every menu
          // does and what the keyboard user expects after Enter. Async work
          // the item kicks off carries on regardless.
          onClick={(event) => {
            const item = (event.target as HTMLElement).closest?.('[role="menuitem"]');
            if (item && item.getAttribute("aria-disabled") !== "true") close();
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
