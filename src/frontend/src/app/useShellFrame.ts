import { useEffect } from "react";

import { loadLogRules } from "../alerts/logRules";
import { loadRuleCatalog } from "../alerts/ruleCatalog";
import type { Session } from "../api/types";
import type { ShellStatus } from "./shellContext";
import { isSimpleOnly, mayReach } from "../session/access";
import { setDisplayZone } from "../time/zone";
import { keepToSimple } from "../ui/ViewToggle";
import { useShellStatus } from "./useShellStatus";
import { useTheme, type ThemeName } from "./useTheme";
import { useTimes, type Times } from "./useTimes";

/** What every look's shell works from (ADR 0021). */
export interface ShellFrame {
  /** The chosen environment and its home snapshot, shared with the screens. */
  status: ShellStatus;
  /** The zone times are shown in, with the switch to UTC. */
  times: Times;
  /** The theme in this browser. */
  theme: ThemeName;
  /**
   * Picks another theme.
   *
   * @param choice - The theme.
   */
  setTheme(choice: ThemeName): void;
}

/**
 * What a shell does whatever it looks like, kept once so no look repeats it: it reads the shared status, holds the
 * theme and the times, sets the zone every formatter reads, keeps the view Simple for a person their teams keep to it,
 * and loads the alert rule catalog.
 *
 * @param session - The signed-in person, whose zone the times start from.
 * @returns The status, the times, and the theme.
 */
export function useShellFrame(session: Session): ShellFrame {
  const status = useShellStatus(mayReach(session, "overview"));
  const [theme, setTheme] = useTheme();
  const times = useTimes(session);

  // The catalog rules word their alerts from the API (ADR 0020), and so do the rules on log queries (ADR 0060);
  // loaded quietly, for every screen. A person without the Alerts area reads no rules.
  const readsAlerts = mayReach(session, "alerts");

  useEffect(() => {
    void loadRuleCatalog();

    if (readsAlerts) {
      void loadLogRules();
    }
  }, [readsAlerts]);

  // Every formatter reads the zone, so it is set before the screens below render (VEY-22).
  setDisplayZone(times.zone);

  // A person every team keeps to the Simple view sees neither the toggle nor Advanced (ADR 0047). Set before the
  // screens below render, and told to those already drawn once the frame has rendered.
  const simpleOnly = isSimpleOnly(session);
  keepToSimple(simpleOnly, false);
  useEffect(() => {
    keepToSimple(simpleOnly, true);

    return () => keepToSimple(false, true);
  }, [simpleOnly]);

  return { status, times, theme, setTheme };
}
