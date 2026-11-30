import { Link } from "react-router";

import type { AlertIgnore } from "../api/types";
import { useMayEdit } from "../session/useMayEdit";
import { ignoreLasts, ignoreOnTarget, ignoreScope } from "./ignoreWords";
import { rulePath } from "./rulePath";
import "./ignoredRows.css";

/** Props for {@link IgnoredRows}. */
interface IgnoredRowsProps {
  /** The ignores, the newest first. */
  ignores: AlertIgnore[];
  /**
   * What each row names: the target it covers, on a rule's page, or the rule, on a target's screen, where the rule
   * opens its page for this target.
   */
  name: "target" | "rule";
  /**
   * Undoes an ignore.
   *
   * @param id - The ignore's ID.
   */
  onStop(id: string): void;
}

/**
 * The ignores as rows (ADR 0031): what each covers, how long it still lasts, who made it, and, for Editors and Admins,
 * Stop ignoring.
 */
export function IgnoredRows({ ignores, name, onStop }: IgnoredRowsProps) {
  const mayEdit = useMayEdit("alerts");
  const now = new Date();

  return (
    <ul className="ignored-rows">
      {ignores.map((ignore) => (
        <li key={ignore.id}>
          <span className="ignored-what">
            {name === "rule" ? (
              <Link to={rulePath(ignore.rule, { kind: ignore.kind, name: ignore.name, part: ignore.part })}>
                {ignoreOnTarget(ignore)}
              </Link>
            ) : (
              <b>{ignoreScope(ignore)}</b>
            )}
            <small>
              {ignoreLasts(ignore, now)} · by {ignore.by}
            </small>
          </span>
          {mayEdit && (
            <button type="button" onClick={() => onStop(ignore.id)}>
              Stop ignoring
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
