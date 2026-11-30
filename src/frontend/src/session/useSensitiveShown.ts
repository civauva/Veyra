import { useContext } from "react";

import { sensitiveShown, type SensitiveShown } from "./access";
import { SessionContext } from "./SessionContext";

/** Every kind shown, for a screen outside a session, as in its own test. */
const everything: SensitiveShown = { sqlText: true, logBodies: true, requestDetails: true };

/**
 * Which sensitive kinds the signed-in person sees (ADR 0047), for a screen that stops offering what the server would
 * refuse: searching log text, filtering by attributes, or downloading a plan. Outside a session, every kind.
 *
 * @returns The kinds they see.
 */
export function useSensitiveShown(): SensitiveShown {
  const value = useContext(SessionContext);

  return value?.state.status === "signedIn" ? sensitiveShown(value.state.session) : everything;
}
