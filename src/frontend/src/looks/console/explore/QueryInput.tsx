import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";

import type { LogSuggestion } from "../../../api/types";
import { applyCompletion, completionAt } from "../../../explore/queryCompletion";
import { highlightParts } from "../../../explore/queryHighlight";
import type { DraftParse } from "../../../explore/useDraftParse";
import { useQuerySuggestions, type SuggestionScope } from "../../../explore/useQuerySuggestions";
import { formatCount } from "../../../logs/format";

/** Props for {@link QueryInput}. */
export interface QueryInputProps {
  /** What is typed. */
  value: string;
  /**
   * Takes what is typed now.
   *
   * @param next - The text.
   */
  onChange(next: string): void;
  /** The newest parse of what is typed, which colours its terms and underlines where it stops; null before any. */
  parsed: DraftParse | null;
  /** Whether the query that runs did not parse, which marks the box. */
  invalid: boolean;
  /** The range and environment suggestions are read in. */
  scope: SuggestionScope;
  /** The example shown while the box is empty. */
  placeholder: string;
  /** The IDs of the lines that describe the box, such as why it stopped. */
  describedBy: string | undefined;
}

/**
 * The query box of Explore's bar (ADR 0060). Behind the text it draws the terms as the server located them: names,
 * operators, values, words, and joints in their own colours, a negated term struck through, and where the server
 * stopped underlined. While a name or a value is typed it offers the property catalog's names and values below, which
 * the arrows walk, Enter or Tab writes in, and Escape closes. The browser never parses the query itself.
 *
 * @param props - The text, its parse, and where suggestions come from.
 */
export function QueryInput({ value, onChange, parsed, invalid, scope, placeholder, describedBy }: QueryInputProps) {
  const inputId = useId();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLSpanElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [active, setActive] = useState(-1);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const completion = caret === null ? null : completionAt(value, caret);
  const suggestions = useQuerySuggestions(completion, scope).filter(
    (suggestion) => suggestion.text !== completion?.prefix,
  );
  const open = completion !== null && suggestions.length > 0 && closedFor !== value;
  // The parse colours the text it read, and what was typed after it stays plain until it is read too.
  const current = parsed !== null && value.startsWith(parsed.text) ? parsed : null;
  const parts = highlightParts(
    value,
    current?.terms ?? [],
    current?.text === value ? (current.problem?.position ?? null) : null,
  );

  useLayoutEffect(() => {
    if (pendingCaret.current !== null && input.current) {
      input.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }

    if (mirror.current && input.current) {
      mirror.current.scrollLeft = input.current.scrollLeft;
    }
  });

  /** Keeps where the caret stands, and the colours under the text as it scrolls. */
  function follow(event: SyntheticEvent<HTMLInputElement>) {
    const target = event.currentTarget;

    setCaret(target.selectionStart === target.selectionEnd ? target.selectionStart : null);

    if (mirror.current) {
      mirror.current.scrollLeft = target.scrollLeft;
    }
  }

  function choose(suggestion: LogSuggestion) {
    if (!completion) {
      return;
    }

    const next = applyCompletion(value, completion, suggestion.text);

    pendingCaret.current = next.caret;
    setCaret(next.caret);
    setActive(-1);
    onChange(next.text);
  }

  function key(event: KeyboardEvent<HTMLInputElement>) {
    if (!open) {
      return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const count = suggestions.length;
      setActive((at) => (event.key === "ArrowDown" ? (at + 1) % count : (at - 1 + count) % count));
    } else if ((event.key === "Enter" || event.key === "Tab") && suggestions[active]) {
      event.preventDefault();
      choose(suggestions[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setClosedFor(value);
      setActive(-1);
    }
  }

  return (
    <div className={invalid ? "cn-query-input ex-query-input bad" : "cn-query-input ex-query-input"}>
      <label htmlFor={inputId} className="visually-hidden">
        Query
      </label>
      <span aria-hidden="true">⌕</span>
      <span className="ex-query-field">
        <span ref={mirror} className="ex-query-mirror" aria-hidden="true" data-testid="query-colours">
          {parts.map((part, at) => (
            <span
              key={at}
              className={["ex-q", `ex-q-${part.kind}`, part.negated ? "neg" : "", part.bad ? "bad" : ""]
                .filter(Boolean)
                .join(" ")}
            >
              {part.text}
            </span>
          ))}
        </span>
        <input
          ref={input}
          id={inputId}
          value={value}
          spellCheck={false}
          autoComplete="off"
          placeholder={placeholder}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            onChange(event.target.value);
            setActive(-1);
            follow(event);
          }}
          onSelect={follow}
          onScroll={follow}
          onBlur={() => setCaret(null)}
          onKeyDown={key}
        />
      </span>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="ex-suggestions"
          aria-label={completion.kind === "value" ? `Values of ${completion.property ?? ""}` : "Properties"}
        >
          {suggestions.map((suggestion, at) => (
            <li
              key={suggestion.text}
              id={`${listId}-${at}`}
              role="option"
              aria-selected={active === at}
              className="ex-suggestion"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(suggestion)}
            >
              <span>{suggestion.text}</span>
              {suggestion.records !== null && <small>{formatCount(suggestion.records)} lines</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
