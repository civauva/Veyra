import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { ApiError, api } from "../api/client";
import type { AlertIgnore, BlockKind } from "../api/types";
import { useIsAdmin } from "../session/useIsAdmin";
import { useMayEdit } from "../session/useMayEdit";
import { NavIcon, type NavIconName } from "../ui/NavIcon";
import { usePopover } from "../ui/usePopover";
import { announceAlertsChanged } from "./alertsChanged";
import { isLogRule } from "./logRules";
import { rulePath, ruleSettingsPath } from "./rulePath";
import { type IgnoreLine, ignoreChoices, ignoreDurations, ruleEverywhere, ruleEverywhereDetail } from "./ignoreWords";
import "./ignoreMenu.css";

/** Props for {@link IgnoreMenu}. */
interface IgnoreMenuProps {
  /** The alert's line: its rule, its block, and its part. */
  line: IgnoreLine;
  /** Called with the ignore once it is made, after every screen was told the alerts changed. */
  onIgnored?: (ignore: AlertIgnore) => void;
}

/** The panel's width, to keep it on the screen; wide enough for the durations on one line. */
const panelWidth = 360;

/** The picture of the choice that covers the whole target, by its kind. */
const targetIcons: Record<BlockKind, NavIconName> = {
  service: "services",
  host: "hosts",
  database: "databases",
  container: "hosts",
  check: "uptime",
};

/** The room the panel keeps from the screen's edges, and from its button. */
const edge = 12;
const gap = 6;

/**
 * The bell-off button on an alert's line and its menu (ADR 0031): ignore this line, ignore the rule on the whole
 * target, or turn the rule off everywhere: a built-in rule on the Settings screen, for Admins, a rule on a log query
 * on its own page (ADR 0060); for an hour, a day, a week, or until undone. Only Editors and Admins see it. The panel
 * sits on the page itself, so a tile that clips its rows does not clip it.
 */
export function IgnoreMenu({ line, onIgnored }: IgnoreMenuProps) {
  const mayEdit = useMayEdit("alerts");
  const admin = useIsAdmin();
  // A rule on a log query is switched off on its own page, by Editors; a built-in rule on Settings, by Admins.
  const everywhere = isLogRule(line.rule) ? rulePath(line.rule) : admin ? ruleSettingsPath(line.rule) : null;
  const { open, toggle, close, rootRef, buttonRef } = usePopover();
  const [hours, setHours] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: "hidden" });
  const panelRef = useRef<HTMLDivElement>(null);

  // Under the button, or above it when the screen ends first; never off the screen.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const panel = panelRef.current;

    if (!open || !button || !panel) {
      setPlace({ visibility: "hidden" });

      return;
    }

    const box = button.getBoundingClientRect();
    const height = panel.offsetHeight;
    const width = Math.min(panelWidth, window.innerWidth - 2 * edge);
    const left = Math.max(edge, Math.min(box.right - width, window.innerWidth - width - edge));
    const below = box.bottom + gap;
    const above = box.top - gap - height;
    const top =
      below + height <= window.innerHeight - edge || above < edge
        ? Math.max(edge, Math.min(below, window.innerHeight - height - edge))
        : above;

    setPlace({ top, left });
  }, [open, buttonRef]);

  // The panel stays where it opened, so a scroll that moves the button closes it rather than leaving it behind. A
  // scroll that leaves the button where it was keeps it open: a phone scrolls the button into view before the tap,
  // and that scroll's event can arrive after the panel opened.
  useEffect(() => {
    const button = buttonRef.current;

    if (!open || !button) {
      return undefined;
    }

    const opened = button.getBoundingClientRect();

    const scrolled = (event: Event) => {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) {
        return;
      }

      const now = button.getBoundingClientRect();

      if (event.type === "resize" || Math.abs(now.top - opened.top) > 1 || Math.abs(now.left - opened.left) > 1) {
        close();
      }
    };

    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", scrolled);

    return () => {
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", scrolled);
    };
  }, [open, close, buttonRef]);

  if (!mayEdit) {
    return null;
  }

  async function ignore(part: string | null) {
    setBusy(true);
    setError(null);

    try {
      const made = await api.ignoreAlert({ rule: line.rule, kind: line.kind, name: line.name, part, hours });

      close(true);
      announceAlertsChanged();
      onIgnored?.(made);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Veyra could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ignore-menu" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="ignore-button"
        aria-label="Ignore this alert"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Ignore this alert"
        onClick={toggle}
      >
        <NavIcon name="mute" size={16} />
      </button>
      {open && (
        <div ref={panelRef} className="ignore-panel" role="dialog" aria-label="Ignore this alert" style={place}>
          <ul>
            {ignoreChoices(line).map((choice) => (
              <li key={choice.part ?? "whole"}>
                <button type="button" disabled={busy} onClick={() => void ignore(choice.part)}>
                  <NavIcon name={choice.part === null ? targetIcons[line.kind] : "target"} size={18} />
                  <span>
                    <b>{choice.title}</b>
                    <small>{choice.detail}</small>
                  </span>
                </button>
              </li>
            ))}
            {everywhere && (
              <li>
                <Link className="ignore-everywhere" to={everywhere} onClick={() => close()}>
                  <NavIcon name="globe" size={18} />
                  <span>
                    <b>{ruleEverywhere(line.rule)}</b>
                    <small>{ruleEverywhereDetail(line.kind, line.rule)}</small>
                  </span>
                </Link>
              </li>
            )}
          </ul>
          <fieldset>
            <legend>For</legend>
            {ignoreDurations.map((duration) => (
              <label key={duration.label} className={duration.hours === hours ? "on" : undefined}>
                <input
                  type="radio"
                  name="ignore-for"
                  checked={duration.hours === hours}
                  onChange={() => setHours(duration.hours)}
                />
                {duration.label}
              </label>
            ))}
          </fieldset>
          {error && (
            <p className="ignore-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
