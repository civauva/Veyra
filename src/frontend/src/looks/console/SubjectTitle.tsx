import { Link } from "react-router";

import type { HeadlineParts } from "../../alerts/headlineParts";
import { ConsoleIcon } from "./ConsoleIcon";

/** Props for {@link SubjectTitle}. */
interface SubjectTitleProps {
  /** What the title is about, and what happened. */
  parts: HeadlineParts;
  /** Whether it is over: then the chip says Resolved in the ok colour with a tick. */
  resolved: boolean;
  /** While it is open: its words, such as "Critical · open", and its colour: red, amber, or blue for advice. */
  open: { words: string; tone: "bad" | "warn" | "advice" };
  /** The page of the thing it is about (ADR 0058); its name then opens it. Left out, the name is plain text. */
  to?: string;
}

/**
 * A screen's title in two lines (VEY-90): what it is about, its kind dimmed and its name strong, and below it, in bold,
 * what happened, with the state chip at its end. Two lines and no more: the drawing beside the title is as tall as
 * they are. Resolved reads as good news, in the ok colour with a tick; open keeps its severity's colour.
 */
export function SubjectTitle({ parts, resolved, open, to }: SubjectTitleProps) {
  return (
    <h1 className="cn-subject-title">
      <span className="cn-subject">
        <span className="cn-subject-kind">{parts.kind}</span>{" "}
        {to ? (
          <Link className="cn-subject-name" to={to}>
            {parts.name}
          </Link>
        ) : (
          parts.name
        )}
        {/* A screen reader hears the two lines as one sentence, not run together. */}
        <span className="visually-hidden">: </span>
      </span>
      <span className="cn-subject-event">
        {parts.event}{" "}
        {resolved ? (
          <span className="cn-pill ok cn-state">
            <ConsoleIcon name="check" size={11} />
            Resolved
          </span>
        ) : (
          <span className={`cn-pill ${open.tone} cn-state`}>
            <span className="cn-state-dot" aria-hidden="true" />
            {open.words}
          </span>
        )}
      </span>
    </h1>
  );
}
