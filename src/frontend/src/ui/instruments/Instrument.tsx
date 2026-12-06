import type { ReactNode } from "react";

import { HelpTip } from "../HelpTip";

/** Props for {@link Instrument}. */
export interface InstrumentProps {
  /** The instrument's name, as "Every request's time"; drawn in small capitals. */
  title: string;
  /** One line on how to read it, as "heat map · each cell counts requests in 3 minutes". */
  note?: string;
  /** What the instrument shows and how to use it, behind the question mark every tile has (AGENTS.md). */
  help: ReactNode;
  /** The instrument's controls at the right of its head: the pick's chip, toggles, a legend. */
  tools?: ReactNode;
  /** The instrument. */
  children: ReactNode;
}

/**
 * The card an instrument sits in, in the look of the VEY-181 sketches: its name in small capitals, a line on how to read
 * it, the question mark, and its controls at the right.
 */
export function Instrument({ title, note, help, tools, children }: InstrumentProps) {
  return (
    <section className="ins-card" aria-label={title}>
      <header className="ins-head">
        <h3>{title}</h3>
        <HelpTip label={title}>{help}</HelpTip>
        {note && <span className="ins-note">{note}</span>}
        {tools && <span className="ins-tools">{tools}</span>}
      </header>
      {children}
    </section>
  );
}
