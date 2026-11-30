import { useState, type ReactNode } from "react";

import type { Advice } from "../../api/types";
import { formatShare } from "../metricFormat";
import { copyText } from "./liveFormat";

/** Props for {@link AdviceItem}. */
export interface AdviceItemProps {
  /** The advice. */
  advice: Advice;
  /** What the share is of, such as "of the server's statement time"; the share is left out when null. */
  shareOf?: string | null;
  /** More under the advice, such as the statements a fix helps. */
  children?: ReactNode;
}

/**
 * One piece of tuning advice (ADR 0044): what is wrong, why it costs time, what to do, and the script to review and
 * copy, with how much of the server's time it can save at most.
 *
 * @returns The list item.
 */
export function AdviceItem({ advice, shareOf = "of the server's statement time", children }: AdviceItemProps) {
  const [copied, setCopied] = useState(false);

  return (
    <li className={`live-finding ${advice.severity}`}>
      <i aria-hidden="true" />
      <div>
        <b>{advice.title}</b>
        <p className="advice-why">{advice.why}</p>
        <p>{advice.fix}</p>
        {shareOf && advice.share > 0 && (
          <p className="advice-meta">
            Saves at most {formatShare(advice.share)} {shareOf}
          </p>
        )}
        {advice.script && (
          <div className="live-actions">
            <code className="live-text">{advice.script}</code>
            <button
              type="button"
              className="button small"
              aria-label={`Copy the script: ${advice.title}`}
              onClick={() => void copyText(advice.script ?? "").then(setCopied)}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
        {children}
      </div>
    </li>
  );
}
