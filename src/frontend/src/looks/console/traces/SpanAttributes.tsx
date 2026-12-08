import { useState, type ReactNode } from "react";
import { Link } from "react-router";

import { groupAttributes, type AttributeEntry } from "../../../traces/spanAttributes";

/** Props for {@link SpanAttributes}. */
export interface SpanAttributesProps {
  /** The span's attributes. */
  attributes: Record<string, string>;
  /**
   * Where an attribute's value leads, such as Explore's logs with `key:value` (ADR 0058), or null for a value that
   * leads nowhere, as one the person's teams hide; the values are plain text when left out.
   */
  lead?: (key: string, value: string) => string | null;
}

/**
 * A span's attributes in groups (VEY-166): the request, the database, the client, and so on, the plumbing folded. A
 * long value gets a line of its own and wraps, a query string is listed parameter by parameter, a user agent is read
 * as a browser and a system with the raw text a click away, and every value can be copied. With a lead, a value opens
 * what it leads to, such as the logs that carry the same value.
 */
export function SpanAttributes({ attributes, lead }: SpanAttributesProps) {
  const groups = groupAttributes(attributes);

  return (
    <div className="tr-attrs">
      {groups.map((group) => (
        <details key={group.id} className="tr-attr-group" open={group.open}>
          <summary>
            {group.label} <small>{group.entries.length}</small>
          </summary>
          <dl>
            {group.entries.map((entry) => (
              <Entry key={entry.key} entry={entry} href={lead?.(entry.key, entry.value) ?? undefined} />
            ))}
          </dl>
        </details>
      ))}
    </div>
  );
}

/** One attribute: its name, its value as best read and leading where the screen says, and a copy button. */
function Entry({ entry, href }: { entry: AttributeEntry; href: string | undefined }) {
  const block = entry.parameters !== undefined || (entry.long && !entry.sameAs && !entry.reading);
  const value = (content: ReactNode) =>
    href ? (
      <Link className="tr-attr-value tr-attr-link" to={href} title={`Find the traces with this ${entry.key}`}>
        {content}
      </Link>
    ) : (
      <span className="tr-attr-value">{content}</span>
    );

  return (
    <div className={block ? "tr-attr block" : "tr-attr"}>
      <dt title={entry.key}>{entry.label}</dt>
      <dd>
        {entry.sameAs ? (
          <span className="tr-attr-same">same as {entry.sameAs}</span>
        ) : entry.parameters ? (
          <span className="tr-attr-params">
            {href ? (
              <Link className="tr-attr-same tr-attr-link" to={href} title={`Find the traces with this ${entry.key}`}>
                {entry.parameters.length} {entry.parameters.length === 1 ? "parameter" : "parameters"}
              </Link>
            ) : (
              <span className="tr-attr-same">
                {entry.parameters.length} {entry.parameters.length === 1 ? "parameter" : "parameters"}
              </span>
            )}
            <span className="tr-attr-value">
              {entry.parameters.map(([name, value], index) => (
                <span key={`${index} ${name}`} className="tr-attr-param">
                  <b>{name}</b>
                  <span>{value}</span>
                </span>
              ))}
            </span>
          </span>
        ) : entry.reading ? (
          <details className="tr-attr-raw">
            <summary>{entry.reading}</summary>
            {value(entry.value)}
          </details>
        ) : (
          value(entry.value)
        )}
      </dd>
      <CopyButton name={entry.key} value={entry.value} />
    </div>
  );
}

/** Copies a value, and says so for a moment. */
function CopyButton({ name, value }: { name: string; value: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      className="tr-attr-copy"
      aria-label={`Copy ${name}`}
      title={copied ? "Copied" : `Copy ${name}`}
      onClick={() => {
        void navigator.clipboard?.writeText(value);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "✓" : "⧉"}
    </button>
  );
}
