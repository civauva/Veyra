import { useContext } from "react";

import { isAdmin, isPreview } from "./access";
import { SessionContext } from "./SessionContext";

/** What a person may do on a screen only Admins change, such as Settings, Ingestion keys, or Integrations. */
export interface AdminOnly {
  /** Whether the controls that change something are shown: for Admins, and outside a session. */
  mayChange: boolean;
  /** Whether an Admin is viewing Veyra as someone (ADR 0047): a read-only preview, where every change is refused. */
  preview: boolean;
}

/**
 * Whether the signed-in person may change a screen of the areas only Admins change (ADR 0047). Teams open Settings,
 * Integrations, and Users to view at most, so a person who is not an Admin reads them and the server refuses every
 * change; during a preview nobody changes anything. Outside a session, as in a screen's own test, the controls stay,
 * as `useMayView` opens every area there.
 *
 * @returns Whether they may change it, and whether this is a preview.
 */
export function useAdminOnly(): AdminOnly {
  const value = useContext(SessionContext);

  if (value?.state.status !== "signedIn") {
    return { mayChange: true, preview: false };
  }

  return { mayChange: isAdmin(value.state.session), preview: isPreview(value.state.session) };
}
