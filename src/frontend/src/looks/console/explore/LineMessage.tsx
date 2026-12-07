import { useState } from "react";

import { messageTokens } from "../../../logs/messageTokens";
import { isHidden } from "../../../ui/hidden";
import { SensitiveText } from "../../../ui/HiddenValue";

/** How much of a long message Simple shows before "show the whole message". */
const foldAt = 160;

/** Props for {@link LineMessage}. */
export interface LineMessageProps {
  /** The message. */
  body: string;
  /** Whether a long message starts folded, as Simple shows it. */
  fold: boolean;
}

/**
 * A line's message, drawn so its parts can be told apart (ADR 0062): what happened in bold, IDs as short chips, the
 * failed step and the exception in their colours with chevrons between the parts of the chain, the figures and words
 * that matter marked, and the rest quieter. Its text is the message, so it can be read, selected, and found. A long
 * message starts folded in Simple. A message the person's teams hide says so.
 *
 * @param props - The message, and whether to fold it.
 */
export function LineMessage({ body, fold }: LineMessageProps) {
  const [whole, setWhole] = useState(false);

  if (isHidden(body)) {
    return (
      <p className="ex-line-message">
        <SensitiveText value={body} />
      </p>
    );
  }

  const folded = fold && !whole && body.length > foldAt;
  const shown = folded ? body.slice(0, foldAt) : body;

  return (
    <p className="ex-line-message">
      {messageTokens(shown).map((token, index) => {
        const key = `${index}-${token.kind}`;

        switch (token.kind) {
          case "lead":
            return (
              <strong key={key} className="ex-tok lead">
                {token.text}
              </strong>
            );
          case "id":
            // Drawn by its first eight characters; the rest stays in the text, so a copied message is the message.
            return (
              <span key={key} className="ex-tok id" title={token.text}>
                {token.text.slice(0, 8)}
                <span className="ex-tok-whole">{token.text.slice(8)}</span>
              </span>
            );
          case "sep":
            // The colon stays in the text; the chevron is drawn by the style sheet.
            return (
              <span key={key} className="ex-tok sep">
                <span className="ex-tok-whole">{token.text}</span>
              </span>
            );
          default:
            return (
              <span key={key} className={`ex-tok ${token.kind}`}>
                {token.text}
              </span>
            );
        }
      })}
      {folded && (
        <>
          {"… "}
          <button type="button" className="ex-line-unfold" onClick={() => setWhole(true)}>
            show the whole message
          </button>
        </>
      )}
    </p>
  );
}
