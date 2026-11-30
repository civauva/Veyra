import { useContext } from "react";

import { isPreview } from "./access";
import { SessionContext } from "./SessionContext";

/**
 * Whether an Admin is viewing Veyra as someone (ADR 0047): a read-only preview, where the server refuses every
 * change, even to what is the person's own, such as their saved views. Outside a session, never.
 *
 * @returns True during a preview.
 */
export function useIsPreview(): boolean {
  const value = useContext(SessionContext);

  return value?.state.status === "signedIn" && isPreview(value.state.session);
}
