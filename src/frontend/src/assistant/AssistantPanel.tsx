import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Link } from "react-router";

import { ruleGuidance } from "../alerts/ruleGuidance";
import type { BlockKind, RelatedFix } from "../api/types";
import { useViewMode } from "../ui/ViewToggle";
import { assistantActions, useAssistant } from "./assistantStore";
import { AssistantIcon, PartIcon, ToneIcon } from "./AssistantIcon";
import { nextOnPage, partElement, previousOnPage } from "./AssistantMarks";
import { partColour, shown, type AssistantPartSpec, type FigureReading, type PageReading, type Tone } from "./entry";
import { PageMap, usePageMeasure } from "./PageMap";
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
 * The Assistant (ADR 0070): a guide to the page in front of the person. It says what the page is for, draws a
 * miniature of the page with each part outlined in its colour and number, and lists the parts with what each shows
 * and what clicking it opens. Pointing at a part, in the miniature or the list, outlines it on the page; clicking
 * walks to it, and "Walk me through it" goes through the parts one by one. One line says how the page stands right
 * now; the figures themselves are on the page, and the panel's own reading of them waits under "More about this page".
 * It is a side panel on wide screens and a sheet from the bottom on phones; Esc closes it and focus returns to its
 * icon.
 */
export function AssistantPanel() {
  const { open, tip, lit, page, limits } = useAssistant();
  const [mode] = useViewMode();
  const [more, setMore] = useState(false);
  const { related, error } = useAssistantReads(page?.thing ?? null, open);
  const entry = page?.entry ?? null;
  const view = useMemo(() => (entry ? shown(entry, mode === "advanced") : null), [entry, mode]);
  const parts = useMemo(() => view?.parts ?? [], [view]);
  const measure = usePageMeasure(parts, open);
  const reading = page && page.data !== null && page.entry.read ? page.entry.read(page.data, limits) : null;

  const bar = useBarHeight(open);

  useOutline(lit, parts);
  useWalkInView(tip);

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

  const walking = tip !== null && parts.some((part) => part.id === tip);

  return (
    <aside
      className="as-panel"
      aria-label="Assistant"
      data-assistant-panel
      data-walking={walking ? "" : undefined}
      style={bar === null ? undefined : ({ "--as-head-height": `${bar}px` } as CSSProperties)}
      onKeyDown={keyed}
    >
      <header className="as-head">
        <span className="as-head-mark">
          <AssistantIcon size={20} />
        </span>
        <span className="as-head-text">
          <span className="as-head-kicker">{page ? "Assistant · your guide to" : "Assistant"}</span>
          <h2>{page ? page.entry.name : "This page"}</h2>
        </span>
        <button type="button" className="as-close" aria-label="Close the Assistant" onClick={close}>
          ×
        </button>
      </header>

      {!page || !view ? (
        <p className="as-quiet">
          The Assistant does not explain this page yet. The question mark on each tile says what the tile shows.
        </p>
      ) : (
        <>
          <section className="as-intro" aria-label="This page">
            <p>{page.entry.purpose}</p>
            {page.entry.question && page.data !== null && <b>{page.entry.question(page.data)}</b>}
          </section>

          {page.entry.read && <RightNow reading={reading} parts={parts} />}

          {measure && (
            <section className="as-map-wrap" aria-label="The page in small">
              <PageMap
                parts={parts}
                measure={measure}
                lit={lit}
                onPoint={(id) => assistantActions.setLit(id ?? tip)}
                onPick={(id) => assistantActions.setTip(id)}
              />
            </section>
          )}

          {walking ? (
            <Walk parts={parts} tip={tip} reading={reading} />
          ) : (
            parts.length > 0 && (
              <button
                type="button"
                className="as-button primary as-walk-start"
                onClick={() => assistantActions.setTip(nextOnPage(parts, 0)?.id ?? null)}
              >
                Walk me through it
              </button>
            )
          )}

          <section className="as-section as-parts-wrap" aria-labelledby="as-parts">
            <h3 id="as-parts" className="as-label">
              Its parts <span>· point at one to find it</span>
            </h3>
            <ol className="as-parts" aria-labelledby="as-parts">
              {parts.map((part, index) => (
                <Part
                  key={part.id}
                  part={part}
                  index={index}
                  missing={measure !== null && measure.boxes[part.id] === null}
                  lit={lit === part.id}
                  tip={tip}
                />
              ))}
            </ol>
          </section>

          <button type="button" className="as-more" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? "Less ▴" : "More about this page ▾"}
          </button>
          {more && (
            <section className="as-section" aria-label="More about this page">
              {view.figures.length > 0 && reading && (
                <>
                  <span className="as-label">What the figures say</span>
                  <ul className="as-figures">
                    {view.figures.map((figure) => (
                      <Figure
                        key={figure.id}
                        id={figure.id}
                        tag={view.tags[figure.id]}
                        label={figure.label}
                        reading={reading.figures?.[figure.id]}
                        lit={lit === figure.id}
                      />
                    ))}
                  </ul>
                </>
              )}

              {/* A page about no single thing, as the Overview, has no fixes or related things of its own to read. */}
              {page.thing !== null && related !== null && (
                <>
                  {related.fixes.length > 0 && (
                    <>
                      <span className="as-label">What to do</span>
                      <Fixes thing={page.thing} fixes={related.fixes} />
                    </>
                  )}
                  {related.related.length > 0 && (
                    <>
                      <span className="as-label">Related</span>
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
                    </>
                  )}
                </>
              )}
              {page.thing !== null && error && <p className="as-quiet">Could not read what belongs with it: {error}</p>}

              {page.entry.more.flow.length > 0 && (
                <>
                  <span className="as-label">Where the figures come from</span>
                  <ol className="as-flow">
                    {[...page.entry.more.flow, "This page"].map((step, index, all) => (
                      <li key={step} className={index === all.length - 1 ? "here" : undefined}>
                        {step}
                      </li>
                    ))}
                  </ol>
                </>
              )}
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

/** Props for {@link RightNow}. */
interface RightNowProps {
  /** The page's reading; null while the screen reads its data. */
  reading: PageReading | null;
  /** The parts the view shows, to number the part to start at. */
  parts: AssistantPartSpec[];
}

/** The one line on how the page stands now, tinted by its tone, and the part to start at when one needs you. */
function RightNow({ reading, parts }: RightNowProps) {
  if (!reading) {
    return (
      <p className="as-now as-none" role="status">
        Reading the page…
      </p>
    );
  }

  const start = reading.start ? parts.findIndex((part) => part.id === reading.start) : -1;

  return (
    <section className={`as-now as-${reading.verdict.tone}`} aria-label="Right now">
      <ToneIcon tone={reading.verdict.tone} />
      <span>
        <b>{reading.verdict.headline}</b> {reading.verdict.text}
      </span>
      {start >= 0 && (
        <button
          type="button"
          className="as-now-start"
          style={{ "--as-part": partColour(start) } as CSSProperties}
          onClick={() => assistantActions.setTip(reading.start ?? null)}
        >
          Start at <span className="as-number">{start + 1}</span>
        </button>
      )}
    </section>
  );
}

/** Props for {@link Part}. */
interface PartProps {
  /** The part. */
  part: AssistantPartSpec;
  /** Its index among the parts shown, which gives its number and colour. */
  index: number;
  /** Whether it is not on the page now, such as a tile removed from the board. */
  missing: boolean;
  /** Whether it is outlined on the page now. */
  lit: boolean;
  /** The part the walk-through stands at, which pointing away returns the outline to. */
  tip: string | null;
}

/**
 * One part in the list: its picture and number in its colour, its name, and what it shows and opens. Pointing at it
 * or focusing it outlines it on the page; clicking walks to it.
 */
function Part({ part, index, missing, lit, tip }: PartProps) {
  const point = () => assistantActions.setLit(part.id);
  const leave = () => assistantActions.setLit(tip);

  return (
    <li style={{ "--as-part": partColour(index) } as CSSProperties}>
      <button
        type="button"
        className={lit ? "as-part lit" : "as-part"}
        disabled={missing}
        onMouseEnter={point}
        onMouseLeave={leave}
        onFocus={point}
        onBlur={leave}
        onClick={() => assistantActions.setTip(part.id)}
      >
        <span className="as-part-badge" aria-hidden="true">
          <PartIcon name={part.icon} />
          <span className="as-number">{index + 1}</span>
        </span>
        <span className="as-part-text">
          <b>
            <span className="visually-hidden">{index + 1}. </span>
            {part.title}
            {missing && <span className="as-part-missing"> · not on the page now</span>}
          </b>
          <span className="as-why">{part.says}</span>
        </span>
      </button>
    </li>
  );
}

/** Props for {@link Walk}. */
interface WalkProps {
  /** The parts the view shows, in reading order. */
  parts: AssistantPartSpec[];
  /** The part the walk stands at. */
  tip: string | null;
  /** The page's reading, whose words for a part say what it shows now; null for none. */
  reading: PageReading | null;
}

/**
 * The walk through the parts: a dot per part in its colour, the part's name and what it shows, and the way back and
 * on. Each step outlines its part on the page and scrolls it into view; a part not on the page now is stepped over.
 */
function Walk({ parts, tip, reading }: WalkProps) {
  const index = parts.findIndex((part) => part.id === tip);
  const part = parts[index];

  if (!part) {
    return null;
  }

  const next = nextOnPage(parts, index + 1);
  const previous = index > 0 ? previousOnPage(parts, index - 1) : undefined;

  return (
    <section
      className="as-walk"
      aria-label="Walk-through"
      style={{ "--as-part": partColour(index) } as CSSProperties}
      aria-live="polite"
    >
      <div className="as-walk-dots" aria-hidden="true">
        {parts.map((one, at) => (
          <span
            key={one.id}
            className={at === index ? "on" : undefined}
            style={{ "--as-part": partColour(at) } as CSSProperties}
          />
        ))}
      </div>
      <span className="as-walk-count">
        {index + 1} of {parts.length}
      </span>
      <b className="as-walk-title">
        <span className="as-number" aria-hidden="true">
          {index + 1}
        </span>
        {part.title}
      </b>
      <p>{reading?.parts?.[part.id] ?? part.says}</p>
      <div className="as-walk-actions">
        <button
          type="button"
          className="as-button"
          disabled={!previous}
          onClick={() => assistantActions.setTip(previous?.id ?? null)}
        >
          ‹ Back
        </button>
        <button
          type="button"
          className="as-button primary"
          onClick={() => assistantActions.setTip(next ? next.id : null)}
        >
          {next ? "Next ›" : "Done"}
        </button>
      </div>
    </section>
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
        onClick={() => marked(id)?.scrollIntoView?.({ block: "nearest", behavior: "smooth" })}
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
  thing: string;
  /** The fixes, one or more. */
  fixes: RelatedFix[];
}

/**
 * What to do about each open alert: its rule's steps (ADR 0061), and for a person who may not act, who may. The steps
 * are what to look at and fix on the thing itself; acknowledging or ignoring the alert is on its page.
 */
function Fixes({ thing, fixes }: FixesProps) {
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
  return document.querySelector<HTMLElement>(`[data-assistant-figure="${CSS.escape(id)}"]`) ?? partElement(id);
}

/**
 * Outlines the part or figure the panel points at, and only it: a part in its colour with its number in the corner,
 * a figure in the accent.
 */
function useOutline(lit: string | null, parts: AssistantPartSpec[]) {
  useEffect(() => {
    const element = lit ? marked(lit) : null;

    if (!element || !lit) {
      return;
    }

    const index = parts.findIndex((part) => part.id === lit);
    const placed = getComputedStyle(element).position !== "static";

    element.classList.add("as-lit");

    if (index >= 0) {
      element.style.setProperty("--as-part", partColour(index));
      element.dataset.assistantNumber = String(index + 1);

      // The number sits in the part's corner, which needs the part to place it; one placed already keeps its own.
      if (!placed) {
        element.style.position = "relative";
      }
    }

    return () => {
      element.classList.remove("as-lit");
      element.style.removeProperty("--as-part");
      delete element.dataset.assistantNumber;

      if (!placed) {
        element.style.removeProperty("position");
      }
    };
  }, [lit, parts]);
}

/**
 * The height of the look's top bar, which the panel's header takes, so the line under the header runs on from the
 * line under the bar. It is measured, as the bar is as tall as its controls, and measured again when it changes.
 *
 * @param open - Whether the panel is open; the closed panel measures nothing.
 * @returns The height in pixels, or null when the look has no bar marked `data-shell-bar`.
 */
function useBarHeight(open: boolean): number | null {
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    const bar = open ? document.querySelector<HTMLElement>("[data-shell-bar]") : null;

    if (!bar) {
      return;
    }

    const measure = () => setHeight(bar.getBoundingClientRect().height || null);

    measure();

    if (typeof ResizeObserver !== "function") {
      return;
    }

    const observer = new ResizeObserver(measure);

    observer.observe(bar);

    return () => observer.disconnect();
  }, [open]);

  return height;
}

/** Brings the part the walk stands at into view, each time it moves. */
function useWalkInView(tip: string | null) {
  useEffect(() => {
    if (tip) {
      partElement(tip)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    }
  }, [tip]);
}
