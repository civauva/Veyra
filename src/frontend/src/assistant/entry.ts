import type { AlertLimit } from "../api/types";

/*
 * What the Assistant knows of one page (ADR 0070): what the page is for, its parts in reading order with what each
 * shows and what clicking in it opens, and, where the page holds figures, one line on how it stands right now. Each
 * page's entry sits beside its screen as `<screen>.assistant.ts`, so a change to the page and to its explanation are
 * one review. The page itself shows the figures; the Assistant guides through it, and figures come second.
 */

/** How a reading stands: fine, needs care soon, act now, or not judged. */
export type Tone = "ok" | "warn" | "bad" | "none";

/** The pictures a part can wear in the panel's list, by what the part is. */
export type PartIcon =
  | "state"
  | "figures"
  | "chart"
  | "list"
  | "table"
  | "map"
  | "filter"
  | "search"
  | "time"
  | "alert"
  | "settings"
  | "people"
  | "key"
  | "link"
  | "text"
  | "action"
  | "heat";

/** One part of a page, marked on the screen by an element whose `data-assistant-part` is its ID. */
export interface AssistantPartSpec {
  /** The part's ID, unique on the page. */
  id: string;
  /** Its name in the list and the walk-through. */
  title: string;
  /** What the part shows and what clicking in it opens, in one or two short sentences. */
  says: string;
  /** Its picture in the list. */
  icon: PartIcon;
  /** Whether only Advanced shows the part. */
  advanced?: boolean;
}

/** One figure of a page, marked on the screen with `data-assistant-figure` and a `FigureTag`. */
export interface AssistantFigureSpec {
  /** The figure's ID, unique on the page. */
  id: string;
  /** The part it belongs to, which gives its tag: the part's number and a letter, such as 3a. */
  part: string;
  /** Its label, as the page words it. */
  label: string;
  /** Whether only Advanced shows the figure. */
  advanced?: boolean;
}

/** What one figure says now. */
export interface FigureReading {
  /** Its value, as the page shows it. */
  value: string;
  /** How it stands against its limit. */
  tone: Tone;
  /** What the value means, in one sentence, such as "Plenty of room. Veyra warns from 80%." */
  says: string;
}

/** What the page says now, read from its own figures. */
export interface PageReading {
  /** The one line on how the page stands now: a bold headline and a short sentence naming the worst thing. */
  verdict: { headline: string; text: string; tone: Tone };
  /** The part to look at first now, such as the open alerts when some are critical; none when all is fine. */
  start?: string;
  /** What each part says now, by part ID, in the walk-through; a part left out says its general sentence. */
  parts?: Record<string, string>;
  /** Each figure's reading, by figure ID; a figure left out has not been read yet. */
  figures?: Record<string, FigureReading>;
}

/** Where a page's figures come from and the words it uses, for "More about this page". */
export interface AssistantMore {
  /** The flow of the figures, from where they start to this page, such as ["SQL Server", "Veyra agent, every minute"]. */
  flow: string[];
  /** The page's words, each with its meaning. */
  terms: { term: string; meaning: string }[];
  /** The guide's address. */
  guide: string;
}

/**
 * One page's entry.
 *
 * @typeParam D - The data the screen already holds, which the entry reads without fetching.
 */
export interface AssistantEntry<D> {
  /** The route the entry explains, by its ID in the route registry (ADR 0021); a test checks it is one. */
  route: string;
  /** The page's name, as the menu words it, such as "Alerts". */
  name: string;
  /** What the page is for, in one sentence. */
  purpose: string;
  /** The question the page answers about its thing, once the data is read; a page about no one thing leaves it out. */
  question?: (data: D) => string;
  /** What the thing is to the person, in one line, once the data is read; a page about no one thing leaves it out. */
  about?: (data: D) => string;
  /** The parts, in reading order. */
  parts: AssistantPartSpec[];
  /** The figures the page marks, in reading order; a page with none marked leaves them out. */
  figures?: AssistantFigureSpec[];
  /**
   * Reads the data against the limits, for the "Right now" line. Pure: it does not fetch. A page with no figures to
   * judge leaves it out.
   */
  read?: (data: D, limits: Limits) => PageReading;
  /** Where the figures come from, the words, and the guide. */
  more: AssistantMore;
}

/** What a page that reads its figures says now: every part's words and every figure's reading. */
export interface FullReading extends PageReading {
  /** What each part says now, by part ID; a part left out says its general sentence. */
  parts: Record<string, string>;
  /** Each figure's reading, by figure ID; a figure left out has not been read yet. */
  figures: Record<string, FigureReading>;
}

/**
 * The entry of a page about one thing whose figures the Assistant reads: the question and the line about the thing,
 * the figures, and their reading are all there.
 *
 * @typeParam D - The data the screen already holds.
 */
export interface ReadingEntry<D> extends AssistantEntry<D> {
  /** The question the page answers about its thing. */
  question: (data: D) => string;
  /** What the thing is to the person, in one line. */
  about: (data: D) => string;
  /** The figures the page marks, in reading order. */
  figures: AssistantFigureSpec[];
  /** Reads the data against the limits. Pure: it does not fetch. */
  read: (data: D, limits: Limits) => FullReading;
}

/** The limits of the rules that watch a thing, by rule; empty until they are read. */
export class Limits {
  private readonly byRule: Map<string, AlertLimit>;

  /**
   * Makes the limits.
   *
   * @param limits - The limits as the server answered them.
   */
  constructor(limits: AlertLimit[] = []) {
    this.byRule = new Map(limits.map((limit) => [limit.rule, limit]));
  }

  /**
   * The limit of a rule that runs and is not ignored on the thing.
   *
   * @param rule - The rule's name.
   * @returns Its limit, or undefined when it is unknown, switched off, or ignored here.
   */
  of(rule: string): AlertLimit | undefined {
    const limit = this.byRule.get(rule);

    return limit && limit.enabled && !limit.ignored ? limit : undefined;
  }

  /**
   * Whether a rule is ignored on the thing, so a reading can say nothing alerts on it.
   *
   * @param rule - The rule's name.
   * @returns True when it is ignored or switched off.
   */
  silenced(rule: string): boolean {
    const limit = this.byRule.get(rule);

    return limit !== undefined && (!limit.enabled || limit.ignored);
  }
}

/**
 * The tags of a page's figures: each its part's number and a letter in the part's order, such as 3a, 3b. Parts are
 * numbered 1, 2, 3, so a part's number and a figure's tag never share a name (ADR 0070).
 *
 * @param parts - The parts shown, in reading order.
 * @param figures - The figures shown, in reading order.
 * @returns The tag of each figure by its ID; a figure of a part not shown has none.
 */
export function figureTags(parts: AssistantPartSpec[], figures: AssistantFigureSpec[]): Record<string, string> {
  const tags: Record<string, string> = {};
  const counted = new Map<string, number>();

  for (const figure of figures) {
    const number = parts.findIndex((part) => part.id === figure.part) + 1;

    if (number > 0) {
      const index = counted.get(figure.part) ?? 0;

      counted.set(figure.part, index + 1);
      tags[figure.id] = `${number}${String.fromCharCode(97 + index)}`;
    }
  }

  return tags;
}

/**
 * Judges a value against a rule's limit: at or past critical is bad, at or past warning needs care.
 *
 * @param value - The value, in the rule's unit; null when unknown.
 * @param limit - The rule's limit; undefined when none applies.
 * @returns The tone; none when either is unknown.
 */
export function judge(value: number | null, limit: AlertLimit | undefined): Tone {
  if (value === null || limit === undefined) {
    return "none";
  }

  const past = (level: number | null) => level !== null && (limit.lowerIsWorse ? value <= level : value >= level);

  return past(limit.critical) ? "bad" : past(limit.warning) ? "warn" : "ok";
}

/** The parts and figures a view shows, and the figures' tags. */
export interface Shown {
  /** The parts shown, in reading order. */
  parts: AssistantPartSpec[];
  /** The figures shown, in reading order. */
  figures: AssistantFigureSpec[];
  /** Each shown figure's tag. */
  tags: Record<string, string>;
}

/**
 * What a view of the page shows: Simple leaves out the parts and figures only Advanced shows, and the numbers follow
 * what is shown, so they always run 1, 2, 3 on screen.
 *
 * @param entry - The page's entry.
 * @param advanced - Whether the view is Advanced.
 * @returns The parts, the figures, and their tags.
 */
export function shown(entry: AssistantEntry<unknown>, advanced: boolean): Shown {
  const parts = entry.parts.filter((part) => advanced || !part.advanced);
  const figures = (entry.figures ?? []).filter(
    (figure) => (advanced || !figure.advanced) && parts.some((part) => part.id === figure.part),
  );

  return { parts, figures, tags: figureTags(parts, figures) };
}

/**
 * The colour of a part by its number on screen, from one fixed set chosen to stand apart from the colours of fine,
 * warning, and critical, so a part's colour never reads as a state. The set repeats past its end.
 *
 * @param index - The part's index among those shown, from 0.
 * @returns The colour, as a CSS value.
 */
export function partColour(index: number): string {
  return partColours[index % partColours.length] ?? "var(--accent)";
}

/** The parts' colours: blue, violet, teal, pink, indigo, cyan, fuchsia, sky. */
const partColours = ["#3b82f6", "#8b5cf6", "#14b8a6", "#ec4899", "#6366f1", "#06b6d4", "#d946ef", "#0ea5e9"];

/** No limits read yet: readings that need one say so instead of judging. */
export const emptyLimits = new Limits();
