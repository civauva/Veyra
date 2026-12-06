import { useContext, useEffect } from "react";
import { useLocation, useNavigate } from "react-router";

import { fromMenu, openedFromMenu } from "../ui/wayBack";
import { SessionContext } from "./SessionContext";

/**
 * Opens the only item of a list directly (VEY-202), when the person chose it on their account and opened the list from
 * the menu: a list of one database server, service, or job opens that one's page in its place. A list reached any
 * other way, such as Back from the item, a trail, or a link, stays a list, since the person came for it.
 *
 * The page replaces the list in the history, so Back leaves both, and it starts afresh as a page opened from the menu
 * does, with no way back to a list never shown.
 *
 * @param only - The only item's page, with the list's range; null while the list is read, has a filter, or holds
 *   anything but exactly one item the person may see.
 */
export function useOpenOnlyItem(only: string | null): void {
  // Outside a session, as a list in a test without one, nobody chose it.
  const session = useContext(SessionContext);
  const location = useLocation();
  const navigate = useNavigate();
  const chosen = session?.state.status === "signedIn" && session.state.session.openOnlyItem === true;
  const fromTheMenu = openedFromMenu(location.state);

  useEffect(() => {
    if (chosen && fromTheMenu && only !== null) {
      void navigate(only, { replace: true, state: fromMenu });
    }
  }, [chosen, fromTheMenu, only, navigate]);
}
