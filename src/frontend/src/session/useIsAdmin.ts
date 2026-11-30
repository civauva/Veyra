import { useContext } from "react";

import { isAdmin } from "./access";
import { SessionContext } from "./SessionContext";

/**
 * Whether the signed-in person is an Admin, for actions only Admins may take, such as adding a server (VEY-83) or
 * editing the topology (ADR 0047). The server's access decides; without one, the role. Outside a session, as in a
 * screen's own test, nobody is.
 *
 * @returns True for an Admin.
 */
export function useIsAdmin(): boolean {
  const value = useContext(SessionContext);

  return value?.state.status === "signedIn" && isAdmin(value.state.session);
}
