import type { NavGroup } from "../../../app/look";
import { consoleNav } from "../nav";

/**
 * City's menu (ADR 0053, 0058): Console's groups, entries, and sections, with the home called City. The groups open as drop-down menus
 * across the top bar, and as Console's sidebar in a drawer on tablets and phones.
 */
export const cityNav: NavGroup[] = consoleNav.map((group) => ({
  ...group,
  entries: group.entries.map((entry) => (entry.route === "home" ? { ...entry, label: "City" } : entry)),
}));
