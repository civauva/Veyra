import { useContext, useEffect, useState, type RefObject } from "react";

import { SessionContext } from "./SessionContext";
import "./emptyPanels.css";

/*
 * Hide empty panels, or show them all (ADR 0054). A dashboard's root carries `data-panels="hide"` or `"all"`; each
 * panel carries `data-panel`, and the line that says a whole panel has nothing in the range carries `data-panel-empty`.
 * The stylesheet hides a panel that holds such a line while the root says hide. The panel still renders and reads its
 * data, so it comes back by itself when something arrives.
 */

/** What {@link useEmptyPanels} returns. */
export interface EmptyPanelsChoice {
  /** Whether every panel shows, the empty ones too. */
  showEmpty: boolean;
  /** The value for the dashboard root's `data-panels`. */
  panels: "hide" | "all";
  /**
   * Hides the empty panels, or shows them all, on every dashboard.
   *
   * @param showEmpty - True to show every panel.
   */
  setShowEmpty(showEmpty: boolean): void;
}

/**
 * The person's choice to hide empty panels or show them all, kept on their account so it follows them to any browser.
 * Empty panels are hidden until they choose. Without a session, as in a component's own test, the choice lasts for the
 * visit.
 *
 * @returns The choice and how to change it.
 */
export function useEmptyPanels(): EmptyPanelsChoice {
  const session = useContext(SessionContext);
  const [visit, setVisit] = useState(false);
  const signedIn = session?.state.status === "signedIn" ? session : null;
  const showEmpty = signedIn?.state.status === "signedIn" ? signedIn.state.session.showEmptyPanels === true : visit;

  function setShowEmpty(next: boolean) {
    if (!signedIn) {
      setVisit(next);

      return;
    }

    // The session changes at once; a choice the account could not keep still holds for this visit.
    signedIn.setShowEmptyPanels(next).catch(() => undefined);
  }

  return { showEmpty, panels: showEmpty ? "all" : "hide", setShowEmpty };
}

/** Props for {@link PanelsToggle}. */
export interface PanelsToggleProps {
  /** Extra class names, for where a screen places it. */
  className?: string;
}

/**
 * The switch at the top right of a dashboard: Hide empty panels or Show all panels, two icons side by side. The one in
 * effect is pressed. On a phone it stays on the trail's row, beside the view lens.
 *
 * @param props - Where the screen places it.
 * @returns The switch.
 */
export function PanelsToggle({ className }: PanelsToggleProps) {
  const { showEmpty, setShowEmpty } = useEmptyPanels();

  return (
    <div
      className={["panels-toggle", "beside-trail", className].filter(Boolean).join(" ")}
      role="group"
      aria-label="Empty panels"
    >
      <button
        type="button"
        aria-pressed={!showEmpty}
        aria-label="Hide empty panels"
        title="Hide empty panels"
        onClick={() => setShowEmpty(false)}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <rect x="2" y="2" width="5" height="5" rx="1.2" />
          <rect x="9" y="2" width="5" height="5" rx="1.2" />
          <rect x="2" y="9" width="5" height="5" rx="1.2" />
          <rect className="panels-toggle-gap" x="9.5" y="9.5" width="4" height="4" rx="1" />
        </svg>
      </button>
      <button
        type="button"
        aria-pressed={showEmpty}
        aria-label="Show all panels"
        title="Show all panels"
        onClick={() => setShowEmpty(true)}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <rect x="2" y="2" width="5" height="5" rx="1.2" />
          <rect x="9" y="2" width="5" height="5" rx="1.2" />
          <rect x="2" y="9" width="5" height="5" rx="1.2" />
          <rect x="9" y="9" width="5" height="5" rx="1.2" />
        </svg>
      </button>
    </div>
  );
}

/**
 * Counts the panels under a root that say they are empty: each counted once, however many empty lines it holds.
 *
 * @param root - The dashboard's root.
 * @returns The number.
 */
function countEmpty(root: HTMLElement): number {
  const panels = new Set<Element>();

  root.querySelectorAll("[data-panel-empty]").forEach((line) => {
    const panel = line.closest("[data-panel]");

    if (panel && root.contains(panel)) {
      panels.add(panel);
    }
  });

  return panels.size;
}

/** Props for {@link HiddenPanels}. */
export interface HiddenPanelsProps {
  /** The dashboard's root, whose panels are counted. */
  root: RefObject<HTMLElement | null>;
  /** Extra class names, for where a screen places it. */
  className?: string;
}

/**
 * The line under a dashboard that says how many empty panels are hidden, with Show all, so no panel seems to vanish.
 * It follows the panels as their reads arrive, and says nothing when none is hidden.
 *
 * @param props - The dashboard's root.
 * @returns The line, or nothing.
 */
export function HiddenPanels({ root, className }: HiddenPanelsProps) {
  const { showEmpty, setShowEmpty } = useEmptyPanels();
  const [hidden, setHidden] = useState(0);

  useEffect(() => {
    const target = root.current;

    if (!target) {
      return;
    }

    const count = () => setHidden(countEmpty(target));
    const observer = new MutationObserver(count);

    count();
    observer.observe(target, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-panel-empty"],
    });

    return () => observer.disconnect();
  }, [root]);

  if (showEmpty || hidden === 0) {
    return null;
  }

  return (
    <p className={["panels-hidden", className].filter(Boolean).join(" ")} role="status">
      {hidden === 1 ? "1 empty panel hidden" : `${hidden} empty panels hidden`}
      <button type="button" className="link-button" onClick={() => setShowEmpty(true)}>
        Show all
      </button>
    </p>
  );
}
