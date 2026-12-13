import type { ReactNode } from "react";

import "./screenHead.css";

/** Props for {@link ScreenHead}. */
export interface ScreenHeadProps {
  /** The screen's name, the page's one heading. */
  title: ReactNode;
  /** What sits beside the name: its help, and badges that say how it stands, as `2 open`; left out for none. */
  beside?: ReactNode;
  /** One sentence on what the screen shows; longer explanations go into the help. Left out for none. */
  sentence?: ReactNode;
  /** The screen's actions, at the right, as Add a check; left out for none. */
  actions?: ReactNode;
  /** The Assistant's name for the head (ADR 0070); left out for none. */
  part?: string;
}

/**
 * The head every screen opens with (VEY-241): the name with its help and badges, one sentence under it, and the
 * screen's actions at the right, in the same sizes and spacing on every screen, so screens of their own, such as
 * Uptime checks, Notifications, and the Audit trail, read like Explore and Jobs.
 *
 * @param props - The name, what sits beside it, the sentence, the actions, and the Assistant's name for it.
 */
export function ScreenHead({ title, beside, sentence, actions, part }: ScreenHeadProps) {
  return (
    <header className="screen-head" data-assistant-part={part}>
      <div className="screen-head-text">
        <h1>
          {title}
          {beside}
        </h1>
        {sentence && <p>{sentence}</p>}
      </div>
      {actions && <div className="screen-head-actions">{actions}</div>}
    </header>
  );
}
