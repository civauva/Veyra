import { useCallback, useContext, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { UNSAFE_NavigationContext } from "react-router";

/**
 * Where a mark leads: an address, built by the caller so it keeps the time range and the pick (ADR 0058), and the
 * words the value under the pointer adds, as "Click to list them".
 */
export interface LeadTo {
  /** The address the mark opens, with the range and the filters that led to it. */
  href: string;
  /** What a click opens, in a few words, as "Click to open the trace". */
  says: string;
}

/** What a mark does when it leads to something on the same screen, such as showing a span beside the waterfall. */
export interface LeadAction {
  /** Opens what the mark stands for. */
  onOpen: () => void;
  /** What a click opens, in a few words, as "Click to show the span". */
  says: string;
}

/** Where a mark leads: an address or an action. */
export type Lead = LeadTo | LeadAction;

/**
 * For one kind of mark an instrument draws, where each mark leads; null for a mark that stands for nothing more. Every
 * instrument takes one of these for every kind of mark it draws, so no mark is a dead end by accident.
 *
 * @example
 * const dot: LeadOf<Dot> = (dot) => ({ href: carryTime(`/traces/${dot.id}`, params), says: "Click to open the trace" });
 */
export type LeadOf<T> = (item: T) => Lead | null;

/** Whether a lead is an address. */
export function isLeadTo(lead: Lead): lead is LeadTo {
  return "href" in lead;
}

/**
 * Opens leads: an address moves within the app without reloading it when a router is there, and an action runs.
 * Instruments work without a router too, as in a component test, where an address is left to the browser.
 *
 * @returns A function that opens a lead.
 */
export function useOpenLead(): (lead: Lead) => void {
  // The navigation context is null outside a router; reading a context is allowed anywhere, unlike useNavigate.
  const navigation = useContext(UNSAFE_NavigationContext) as { navigator?: { push(to: string): void } } | null;
  const navigator = navigation?.navigator ?? null;

  return useCallback(
    (lead: Lead) => {
      if (!isLeadTo(lead)) {
        lead.onOpen();

        return;
      }

      if (navigator) {
        navigator.push(lead.href);
      } else {
        window.location.assign(lead.href);
      }
    },
    [navigator],
  );
}

/** Whether a click asks the browser for a new tab or window, which a link leaves to the browser. */
function wantsNewPlace(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1;
}

/** Props for {@link Mark}. */
export interface MarkProps {
  /** Where the mark leads, or null for a mark that stands for nothing more: it is drawn, but never focused. */
  lead: Lead | null;
  /** The kind of mark, as `dot`, `cell`, `row`; tests and styles find marks by it. */
  kind: string;
  /** The mark's accessible name; its text content when left out. What a click opens is added to it. */
  label?: string;
  /** Classes for the mark. */
  className?: string;
  /** Inline style, for a size or a place the drawing sets, as an event dot's size. */
  style?: CSSProperties;
  /** The ID, for an instrument whose surface points at its active mark. */
  id?: string;
  /** Whether the mark can be reached with Tab; instruments with one Tab stop leave it at -1. */
  tabIndex?: number;
  /** Whether the mark is the chosen one, for marks that pick, such as a span shown beside the waterfall. */
  pressed?: boolean;
  /** Called when the pointer or the focus comes to the mark, to show its value, with how it came: a pointer type or `focus`. */
  onShow?: (how: string) => void;
  /**
   * Called before the mark opens; returning false keeps it closed, as the first tap of a touch does, which only shows
   * the value.
   */
  onBeforeOpen?: () => boolean;
  /** The mark's drawing or text. */
  children: ReactNode;
}

/**
 * One mark of an HTML instrument: a link when it leads to an address, a button when it runs an action, and plain text
 * when it stands for nothing more, so a mark with nowhere to go can never be focused or clicked.
 */
export function Mark({
  lead,
  kind,
  label,
  className,
  style,
  id,
  tabIndex,
  pressed,
  onShow,
  onBeforeOpen,
  children,
}: MarkProps) {
  const open = useOpenLead();

  if (lead === null) {
    return (
      <span
        className={className}
        style={style}
        title={label}
        data-mark={kind}
        data-lead="none"
        id={id}
        onPointerEnter={(event) => onShow?.(event.pointerType)}
      >
        {children}
      </span>
    );
  }

  const name = label === undefined ? undefined : `${label}. ${lead.says}`;

  if (isLeadTo(lead)) {
    return (
      <a
        className={className}
        style={style}
        data-mark={kind}
        data-lead="href"
        id={id}
        href={lead.href}
        tabIndex={tabIndex}
        aria-label={name}
        aria-current={pressed ? "true" : undefined}
        title={label === undefined ? lead.says : undefined}
        onPointerEnter={(event) => onShow?.(event.pointerType)}
        onFocus={() => onShow?.("focus")}
        onClick={(event) => {
          if (wantsNewPlace(event)) {
            return;
          }

          event.preventDefault();

          if (onBeforeOpen?.() !== false) {
            open(lead);
          }
        }}
      >
        {children}
      </a>
    );
  }

  return (
    <button
      type="button"
      className={className}
      style={style}
      data-mark={kind}
      data-lead="action"
      id={id}
      tabIndex={tabIndex}
      aria-label={name}
      aria-pressed={pressed}
      title={label === undefined ? lead.says : undefined}
      onPointerEnter={(event) => onShow?.(event.pointerType)}
      onFocus={() => onShow?.("focus")}
      onClick={() => {
        if (onBeforeOpen?.() !== false) {
          open(lead);
        }
      }}
    >
      {children}
    </button>
  );
}

/** Props for {@link SvgMark}. */
export interface SvgMarkProps {
  /** Where the mark leads, or null for a mark that stands for nothing more. */
  lead: Lead | null;
  /** The kind of mark, as `dot`, `cell`, `bar`. */
  kind: string;
  /** The mark's accessible name; what a click opens is added to it. */
  label: string;
  /** The ID, so the instrument's surface can point at its active mark. */
  id?: string;
  /** Classes for the mark's group. */
  className?: string;
  /** Called when the pointer comes to the mark, to show its value, with the pointer type. */
  onShow?: (how: string) => void;
  /** Called before the mark opens; returning false keeps it closed, as the first tap of a touch does. */
  onBeforeOpen?: () => boolean;
  /** The mark's shapes. */
  children: ReactNode;
}

/**
 * One mark of a drawn instrument: an SVG link when it leads to an address, a group with the button role when it runs
 * an action, and a plain group when it stands for nothing more. Marks are never Tab stops of their own: the
 * instrument's surface is, and the arrow keys move between its marks.
 */
export function SvgMark({ lead, kind, label, id, className, onShow, onBeforeOpen, children }: SvgMarkProps) {
  const open = useOpenLead();

  if (lead === null) {
    return (
      <g
        className={className}
        data-mark={kind}
        data-lead="none"
        id={id}
        onPointerEnter={(event) => onShow?.(event.pointerType)}
      >
        {children}
      </g>
    );
  }

  const name = `${label}. ${lead.says}`;

  if (isLeadTo(lead)) {
    return (
      <a
        className={className}
        data-mark={kind}
        data-lead="href"
        id={id}
        href={lead.href}
        tabIndex={-1}
        aria-label={name}
        onPointerEnter={(event) => onShow?.(event.pointerType)}
        onClick={(event) => {
          if (wantsNewPlace(event)) {
            return;
          }

          event.preventDefault();

          if (onBeforeOpen?.() !== false) {
            open(lead);
          }
        }}
      >
        {children}
      </a>
    );
  }

  return (
    <g
      className={className}
      role="button"
      data-mark={kind}
      data-lead="action"
      id={id}
      tabIndex={-1}
      aria-label={name}
      onPointerEnter={(event) => onShow?.(event.pointerType)}
      onClick={() => {
        if (onBeforeOpen?.() !== false) {
          open(lead);
        }
      }}
    >
      {children}
    </g>
  );
}
