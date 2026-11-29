import { useId } from "react";

import type { BlockKind } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { IgnoredRows } from "./IgnoredRows";
import { useIgnores } from "./useIgnores";

/** Props for {@link IgnoredHere}. */
interface IgnoredHereProps {
  /** The kind of block the screen is about. */
  kind: BlockKind;
  /** Its name, as its alerts name it, such as `microsoft.sql_server sql-prod-01`. */
  name: string;
  /** Classes for the section, such as `advanced-only`. */
  className?: string;
}

/**
 * The rules ignored on a target, on its screen (ADR 0031), so a quieted line is not forgotten. It shows nothing while
 * nothing is ignored there.
 */
export function IgnoredHere({ kind, name, className }: IgnoredHereProps) {
  const { ignores, stop } = useIgnores({ kind, name });
  const heading = useId();

  if (!ignores || ignores.length === 0) {
    return null;
  }

  return (
    <section className={className ? `ignored-here ${className}` : "ignored-here"} aria-labelledby={heading}>
      <h2 id={heading}>
        Ignored here
        <HelpTip label="Ignored here">
          Rules someone ignored on this {kind === "database" ? "server" : kind}: they open no alert for what they cover
          until the ignore ends or is stopped. Open a rule for what it watches.
        </HelpTip>
      </h2>
      <IgnoredRows ignores={ignores} name="rule" onStop={(id) => void stop(id)} />
    </section>
  );
}
