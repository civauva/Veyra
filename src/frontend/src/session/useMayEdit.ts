import { useContext } from "react";

import type { AccessAreaName } from "../api/types";
import { mayReach } from "./access";
import { SessionContext } from "./SessionContext";

/**
 * Whether the signed-in person may change things in an area, such as ignoring an alert (ADR 0031) or resolving an
 * issue: their teams give it Edit, capped by their role (ADR 0047). Without access from the server, Editors and Admins
 * may. Outside a session, as in a screen's own test, nobody may.
 *
 * @param area - The area the change belongs to.
 * @returns True when they may edit there.
 */
export function useMayEdit(area: AccessAreaName): boolean {
  const value = useContext(SessionContext);

  return value?.state.status === "signedIn" && mayReach(value.state.session, area, "edit");
}
