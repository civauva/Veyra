import { useContext } from "react";

import { SessionContext } from "./SessionContext";

/**
 * Whether the signed-in person is an Editor or an Admin, for what Editors may do, such as ignoring an alert (ADR 0031).
 * Outside a session, as in a screen's own test, nobody is.
 *
 * @returns True for an Editor or an Admin.
 */
export function useMayEdit(): boolean {
  const value = useContext(SessionContext);
  const role = value?.state.status === "signedIn" ? value.state.session.role : null;

  return role === "Editor" || role === "Admin";
}
