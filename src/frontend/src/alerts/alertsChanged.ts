import { useEffect, useRef } from "react";

/** The page-wide event that says someone changed which alerts are open, as by ignoring one (ADR 0031). */
const eventName = "veyra:alerts-changed";

/**
 * Tells every screen that the open alerts changed, so what shows them asks the server again at once rather than at its
 * next refresh.
 */
export function announceAlertsChanged(): void {
  window.dispatchEvent(new Event(eventName));
}

/**
 * Calls back when someone changed which alerts are open.
 *
 * @param changed - What to do then, such as reading the screen's data again.
 */
export function useAlertsChanged(changed: () => void): void {
  const latest = useRef(changed);

  useEffect(() => {
    latest.current = changed;
  });

  useEffect(() => {
    const heard = () => latest.current();

    window.addEventListener(eventName, heard);

    return () => window.removeEventListener(eventName, heard);
  }, []);
}
