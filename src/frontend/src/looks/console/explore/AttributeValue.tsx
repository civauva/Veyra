import { useState } from "react";

import { Breakable } from "../../../logs/Breakable";
import { valueShape } from "../../../logs/valueShape";
import { ConsoleIcon } from "../ConsoleIcon";

/** Props for {@link AttributeValue}. */
export interface AttributeValueProps {
  /** The attribute's name, which the copy button says. */
  name: string;
  /** Its value. */
  value: string;
}

/**
 * An attribute's value on an opened line, drawn as what it is (ADR 0062): an ID as a short chip with a button that
 * copies the whole of it, a path and a name in code as their segments, the last segment of a name in the accent
 * colour, since it says what ran. Anything else is the value as it is, breaking where it may. The whole value is
 * always the element's text or its title, so it can be read and selected.
 *
 * @param props - The attribute's name and value.
 */
export function AttributeValue({ name, value }: AttributeValueProps) {
  const shape = valueShape(value);

  switch (shape.kind) {
    case "id":
      return <IdChip name={name} value={value} short={shape.short} />;
    case "path":
      return (
        <span className="ex-crumbs path" title={value}>
          {shape.parts.map((part, index) => (
            <span key={`${index}-${part}`} className={index === shape.parts.length - 1 ? "ex-crumb last" : "ex-crumb"}>
              <span className="ex-crumb-sep">/</span>
              <span className="ex-crumb-name">{part}</span>
            </span>
          ))}
        </span>
      );
    case "dotted":
      return (
        <span className="ex-crumbs" title={value}>
          {shape.parts.map((part, index) => (
            <span key={`${index}-${part}`} className={index === shape.parts.length - 1 ? "ex-crumb last" : "ex-crumb"}>
              {index > 0 && (
                <span className="ex-crumb-sep" aria-hidden="true">
                  ›
                </span>
              )}
              {/* The dot stays in the text, so a copied value is the value. */}
              {index > 0 && <span className="ex-crumb-dot">.</span>}
              <span className="ex-crumb-name">{part}</span>
            </span>
          ))}
          {shape.note && <span className="ex-crumb-note"> {shape.note}</span>}
        </span>
      );
    default:
      return <Breakable text={value} />;
  }
}

/** An ID drawn short, the whole of it in its title and copied by its button. */
function IdChip({ name, value, short }: { name: string; value: string; short: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="ex-id">
      <span className="ex-id-text" title={value}>
        {short}
      </span>
      <button
        type="button"
        className="ex-id-copy"
        aria-label={copied ? `Copied ${name}` : `Copy ${name}`}
        title={copied ? "Copied" : `Copy ${value}`}
        onClick={() => void copy()}
      >
        <ConsoleIcon name={copied ? "check" : "copy"} size={13} />
      </button>
    </span>
  );
}
