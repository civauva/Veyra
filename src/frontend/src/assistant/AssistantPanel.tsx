import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";

import { ruleGuidance } from "../alerts/ruleGuidance";
import type { BlockKind, RelatedFix } from "../api/types";
import { useViewMode } from "../ui/ViewToggle";
import { assistantActions, useAssistant } from "./assistantStore";
import { AssistantIcon, ToneIcon } from "./AssistantIcon";
import { nextOnPage } from "./AssistantMarks";
import { shown, type FigureReading, type Tone } from "./entry";
import { useAssistantReads } from "./useAssistantReads";
import "./assistant.css";

/** The ID of the top bar's icon, where focus returns when the panel closes. */
export const assistantButtonId = "assistant-button";

/** The words of each tone, as the colours mean them everywhere in Veyra. */
const toneWords: Record<Exclude<Tone, "none">, string> = {
  ok: "Fine",
  warn: "Needs care soon",
  bad: "Act now",
};

/**
 * The Assistant (ADR 0070): the page in front of the person explained from its own figures. It says the question the
 * page answers and one verdict, reads each figure against its limit, says what to do about each warning by the
 * person's rights, and links what belongs with the page. "Show me on the page" puts the parts' numbers on the screen.
 * It is a side panel on wide screens and a sheet from the bottom on phones; Esc closes it and focus returns to its
 * icon.
 */
export function AssistantPanel() {
  const { open, marks, lit, page, limits } = useAssistant();
  const [mode] = useViewMode();
  const [more, setMore] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const { related, error } = useAssistantReads(page?.thing ?? null, open);
  const entry = page?.entry ?? null;
  const view = useMemo(() => (entry ? shown(entry, mode === "advanced") : null), [entry, mode]);
  const reading = page && page.data !== null ? page.entry.read(page.data, limits) : null;

  useOutline(lit);

  if (!open) {
    return null;
  }

  /** Closes the panel and gives focus back to its icon. */
  function close() {
    assistantActions.setOpen(false);
    document.getElementById(assistantButtonId)?.focus();
  }

  function keyed(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  }

  return (
    <aside
      ref={panel}
      className="as-panel"
      aria-label="Assistant"
      data-assistant-panel
      data-marks={marks ? "" : undefined}
      onKeyDown={keyed}
    >
      <header className="as-head">
        <AssistantIcon size={18} />
        <h2>Assistant</h2>
        <button type="button" className="as-close" aria-label="Close the Assistant" onClick={close}>
          ×
        </button>
      </header>

      {!page || !view ? (
        <p className="as-quiet">
          The Assistant does not explain this page yet. The question mark on each tile says what the tile shows.
        </p>
      ) : !reading ? (
        <p className="as-quiet" role="status">
          Reading the page…
        </p>
      ) : (
        <>
          <section className="as-question" aria-label="This page answers">
            <span className="as-label">This page answers</span>
            <b>{page.entry.question(page.data)}</b>
            <span>{page.entry.about(page.data)}</span>
          </section>

          <section className={`as-verdict as-${reading.verdict.tone}`} aria-label="In short">
            <ToneIcon tone={reading.verdict.tone} />
            <span>
              <b>{reading.verdict.headline}</b> {reading.verdict.text}
            </span>
          </section>

          <button
            type="button"
            className={marks ? "as-show on" : "as-show"}
            aria-pressed={marks}
            onClick={() => assistantActions.setMarks(!marks)}
          >
            <span className="as-show-dots" aria-hidden="true">
              <span />
              <span />
            </span>
            {marks ? "Hide the numbers on the page" : "Show me on the page"}
          </button>
          {marks && view.parts.length > 0 && (
            <button
              type="button"
              className="as-button as-walk"
              onClick={() => assistantActions.setTip(nextOnPage(view.parts, 0)?.id ?? null)}
            >
              Walk me through it
            </button>
          )}

          <section className="as-section" aria-labelledby="as-figures">
            <h3 id="as-figures" className="as-label">
              What the figures say <span>· point at one</span>
            </h3>
            <ul className="as-figures">
              {view.figures.map((figure) => (
                <Figure
                  key={figure.id}
                  id={figure.id}
                  tag={view.tags[figure.id]}
                  label={figure.label}
                  reading={reading.figures[figure.id]}
                  lit={lit === figure.id}
                />
              ))}
            </ul>
          </section>

          <section className="as-section" aria-labelledby="as-todo">
            <h3 id="as-todo" className="as-label">
              What to do
            </h3>
            <Fixes thing={page.thing} fixes={related?.fixes ?? null} error={error} />
          </section>

          <section className="as-section" aria-labelledby="as-related">
            <h3 id="as-related" className="as-label">
              Related
            </h3>
            {related === null ? (
              <p className="as-quiet">{error ? `Could not read: ${error}` : "Reading…"}</p>
            ) : related.related.length === 0 ? (
              <p className="as-quiet">Nothing else belongs with this page now.</p>
            ) : (
              <ul className="as-related">
                {related.related.map((link) => (
                  <li key={link.href}>
                    <Link to={link.href}>
                      <span className="as-related-top">
                        <b>{link.label}</b>
                        {link.needs ? (
                          <span className="as-chip role">{link.needs}</span>
                        ) : link.count !== null ? (
                          <span className="as-chip">{link.count}</span>
                        ) : null}
                      </span>
                      <span className="as-why">{link.why}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <button type="button" className="as-more" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? "Less ▴" : "More about this page ▾"}
          </button>
          {more && (
            <section className="as-section" aria-label="More about this page">
              <span className="as-label">Where the figures come from</span>
              <ol className="as-flow">
                {[...page.entry.more.flow, "This page"].map((step, index, all) => (
                  <li key={step} className={index === all.length - 1 ? "here" : undefined}>
                    {step}
                  </li>
                ))}
              </ol>
              <span className="as-label">What the colours mean</span>
              <ul className="as-colours">
                {(Object.keys(toneWords) as Exclude<Tone, "none">[]).map((tone) => (
                  <li key={tone} className={`as-chip as-${tone}`}>
                    ● {toneWords[tone]}
                  </li>
                ))}
              </ul>
              {page.entry.more.terms.map((term) => (
                <p key={term.term} className="as-term">
                  <b>{term.term}</b> · {term.meaning}
                </p>
              ))}
              <a href={page.entry.more.guide} target="_blank" rel="noreferrer">
                Open the guide ↗
              </a>
            </section>
          )}
        </>
      )}
    </aside>
  );
}

/** Props for {@link Figure}. */
interface FigureProps {
  /** The figure's ID, which outlines it on the page. */
  id: string;
  /** Its tag, such as 3a. */
  tag: string | undefined;
  /** Its label. */
  label: string;
  /** What it says now; undefined until read. */
  reading: FigureReading | undefined;
  /** Whether it is outlined on the page now. */
  lit: boolean;
}

/** One figure's line: its tag, label, and value, and what the value means. Pointing at it outlines it on the page. */
function Figure({ id, tag, label, reading, lit }: FigureProps) {
  const point = () => assistantActions.setLit(id);
  const leave = () => assistantActions.setLit(null);

  return (
    <li>
      <button
        type="button"
        className={lit ? "as-figure lit" : "as-figure"}
        onMouseEnter={point}
        onMouseLeave={leave}
        onFocus={point}
        onBlur={leave}
        onClick={() => scrollTo(id)}
      >
        <span className="as-figure-top">
          {tag && <span className={lit ? "as-tag lit" : "as-tag"}>{tag}</span>}
          <b>{label}</b>
          {reading && <span className={`as-chip as-${reading.tone}`}>{reading.value}</span>}
        </span>
        <span className="as-why">{reading?.says ?? "Not read yet."}</span>
      </button>
    </li>
  );
}

/** Props for {@link Fixes}. */
interface FixesProps {
  /** The thing's ID, whose name and kind fill in the steps. */
  thing: string | null;
  /** The fixes; null while they are read. */
  fixes: RelatedFix[] | null;
  /** Why they could not be read; null when they could. */
  error: string | null;
}

/**
 * What to do about each open alert: its rule's steps (ADR 0061), and for a person who may not act, who may. The steps
 * are what to look at and fix on the thing itself; acknowledging or ignoring the alert is on its page.
 */
function Fixes({ thing, fixes, error }: FixesProps) {
  if (fixes === null) {
    return <p className="as-quiet">{error ? `Could not read: ${error}` : "Reading…"}</p>;
  }

  if (fixes.length === 0 || thing === null) {
    return <p className="as-quiet">Nothing needs you now.</p>;
  }

  const [kind, , ...rest] = thing.split(":");
  const name = rest.join(":");

  return (
    <ol className="as-fixes">
      {fixes.map((fix) => {
        const guidance = ruleGuidance({
          rule: fix.rule,
          block: { kind: kind as BlockKind, name, part: fix.part, id: thing },
        });

        return (
          <li key={fix.alert} className={fix.severity === "Critical" ? "as-bad" : "as-warn"}>
            <Link to={`/alerts/${fix.alert}`} className="as-fix-title">
              {fix.title}
            </Link>
            {guidance && (
              <ol className="as-steps">
                {guidance.steps.slice(0, 3).map((step) => (
                  <li key={step.text}>{step.text}</li>
                ))}
              </ol>
            )}
            <p className="as-who">
              {fix.mayAct
                ? "You may acknowledge or ignore it on its page."
                : `${fix.who ?? "An Editor"} may act on it; you can follow the alert from its page.`}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

/** The element on the page that a part or figure ID marks. */
function marked(id: string): HTMLElement | null {
  const value = CSS.escape(id);

  return document.querySelector<HTMLElement>(`[data-assistant-figure="${value}"], [data-assistant-part="${value}"]`);
}

/** Brings a figure or part into view. */
function scrollTo(id: string) {
  marked(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/** Outlines the part or figure the panel points at, and only it. */
function useOutline(lit: string | null) {
  useEffect(() => {
    const element = lit ? marked(lit) : null;

    element?.classList.add("as-lit");

    return () => element?.classList.remove("as-lit");
  }, [lit]);
}
