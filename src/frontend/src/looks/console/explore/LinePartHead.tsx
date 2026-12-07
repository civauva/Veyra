import type { ReactNode } from "react";

import { HelpTip } from "../../../ui/HelpTip";
import { ConsoleIcon, type ConsoleIconName } from "../ConsoleIcon";

/** Props for {@link LinePartHead}. */
export interface LinePartHeadProps {
  /** The heading's ID, which its section is labelled by. */
  id: string;
  /** The picture before the heading. */
  icon: ConsoleIconName;
  /** The heading. */
  title: string;
  /** A few words after the heading, such as what the part counts; not part of its name. */
  note?: string;
  /** What the part means, behind a question mark; none when left out. */
  children?: ReactNode;
}

/**
 * The caption of a part of an opened line (ADR 0062): a small picture, the part's name in small capitals, a note after
 * it, and the question mark that explains it. The section is named by the heading alone.
 *
 * @param props - The heading, its picture, its note, and its explanation.
 */
export function LinePartHead({ id, icon, title, note, children }: LinePartHeadProps) {
  return (
    <header className="ex-line-part-head">
      <ConsoleIcon name={icon} size={13} />
      <h4 id={id}>{title}</h4>
      {note && <span className="ex-line-part-note">· {note}</span>}
      {children && <HelpTip label={title}>{children}</HelpTip>}
    </header>
  );
}
