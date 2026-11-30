import { useContext } from "react";

import type { AccessAreaName } from "../api/types";
import { isSimpleOnly, mayReach } from "./access";
import { SessionContext } from "./SessionContext";

/**
 * Whether the signed-in person may open an area (ADR 0047), for a screen that shows a part of another area, such as
 * the Overview's Topology tab. Outside a session, as in a screen's own test, every area is open.
 *
 * @param area - The area.
 * @returns True when they may at least view it.
 */
export function useMayView(area: AccessAreaName): boolean {
  const value = useContext(SessionContext);

  return value?.state.status !== "signedIn" || mayReach(value.state.session, area);
}

/**
 * Whether every team keeps the signed-in person to the Simple view (ADR 0047): the Advanced-only parts, such as the
 * Topology and Data flow tabs, answer 403 for them. Outside a session, nobody is kept to it.
 *
 * @returns True when they see only the Simple view.
 */
export function useSimpleOnly(): boolean {
  const value = useContext(SessionContext);

  return value?.state.status === "signedIn" && isSimpleOnly(value.state.session);
}
