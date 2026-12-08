import { useId, useState } from "react";

import { useSession } from "../session/useSession";
import { HelpTip } from "../ui/HelpTip";

/**
 * The Lists section of the Account page (VEY-202): whether a list opened from the menu that holds only one item, such
 * as the only database server, opens that item's page instead. Off by default; the account keeps the choice, so it
 * follows the person to every device.
 */
export function ListsPanel() {
  const { state, setOpenOnlyItem } = useSession();
  const on = state.status === "signedIn" && state.session.openOnlyItem === true;
  const [error, setError] = useState<string | null>(null);
  const name = useId();
  const note = useId();

  async function choose(open: boolean) {
    setError(null);

    try {
      await setOpenOnlyItem(open);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  return (
    <section className="account-panel" aria-labelledby="account-lists" data-assistant-part="lists">
      <div className="account-panel-head">
        <h2 id="account-lists">Lists</h2>
        <HelpTip label="Lists">
          Services, Hosts, Containers, Databases, Jobs, and Checks, opened from the menu. With one item you may see in
          the list, its page opens in the list&apos;s place, keeping the time range; Back returns to where you were
          before. A list opened any other way, or narrowed by a filter, stays a list.
        </HelpTip>
      </div>
      <div className="account-choice">
        <div>
          <span id={name} className="account-choice-name">
            Open the only item directly
          </span>
          <p id={note} className="account-choice-note">
            When a list holds only one item, such as your only database server, open its page instead of the list.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={on}
          aria-labelledby={name}
          aria-describedby={note}
          onClick={() => void choose(!on)}
        />
      </div>
      {error && (
        <p className="people-error" role="alert">
          Could not keep the choice: {error}
        </p>
      )}
    </section>
  );
}
