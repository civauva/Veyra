import { Fragment, useId, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useInRouterContext, useNavigate } from "react-router";

import { useShell } from "../app/shellContext";
import { useEmbedded } from "./embedded";
import { ViewSwitch, ViewToggle } from "./ViewToggle";
import { usePopover } from "./usePopover";
import { useCameFrom, wayLabel } from "./wayBack";
import "./screenBar.css";

/** One step of the trail to the screen. */
export interface Crumb {
  /** What it says, or a control of its own, such as a server switcher. */
  label: ReactNode;
  /** Where it leads; the screen itself, the last step, has none. */
  to?: string;
}

/** Props for {@link ScreenBar}. */
export interface ScreenBarProps {
  /** The trail to the screen, from the top: `Metrics › web-01`. */
  trail: Crumb[];
  /** Whether the screen has the Simple and Advanced views; its toggle then ends the bar, or sits in the shell's top bar. */
  view?: boolean;
  /** The screen's own controls, such as its time range, placed before the view toggle. */
  children?: ReactNode;
}

/**
 * The bar across the top of a screen (VEY-62): where the screen is on the left, its controls on the right, and the
 * Simple and Advanced toggle always at the right end, so it never moves between screens, tabs, or views. Inside the
 * app's frame it fills the frame's own bar, which stays put while the screen scrolls; outside it, as in a component
 * test, it is drawn in place. Where the shell's top bar has a place for the toggle, as Console's on wider screens, the
 * toggle goes there instead, beside the time range. A look may ask for one Advanced switch instead of the pair; on a
 * phone that lens sits at the end of the trail's row.
 *
 * A screen opened from somewhere other than its own trail starts the trail with "← where you came from" (ADR 0058),
 * which goes back to that page as it was; the screen's trail names it for the next screen's way back. On a phone the
 * trail's middle steps fold into "…", which opens them.
 *
 * A page drawn inside another (ADR 0058), as a thing under an incident's strip, has no bar: the page around it has one.
 *
 * @param props - The trail, whether the screen has views, and its controls.
 * @returns The bar's content.
 */
export function ScreenBar(props: ScreenBarProps) {
  return useEmbedded() ? null : <OwnScreenBar {...props} />;
}

/**
 * The bar of a page of its own.
 *
 * @param props - The trail, whether the screen has views, and its controls.
 */
function OwnScreenBar({ trail, view = false, children }: ScreenBarProps) {
  const { bar, viewSlot, viewSwitch } = useShell();
  const toggleInSlot = view && viewSlot;
  const toggle = viewSwitch ? <ViewSwitch /> : <ViewToggle />;
  // On a phone the lens is an eye alone, small enough for the trail's row, so it does not take a row of its own.
  const toolsToggle = viewSwitch ? <ViewSwitch className="beside-trail" /> : toggle;
  // Outside a router, as some component tests draw it, there is no history to lead back through.
  const routed = useInRouterContext();

  const content = (
    <>
      <nav className="screen-trail" aria-label="Where you are">
        {routed ? <RoutedTrail trail={trail} /> : <Trail trail={trail} back={null} />}
      </nav>
      <div className="screen-tools">
        {children}
        {view && !toggleInSlot && toolsToggle}
      </div>
    </>
  );

  return (
    <>
      {bar ? createPortal(content, bar) : <div className="screen-bar">{content}</div>}
      {toggleInSlot && createPortal(toggle, viewSlot)}
    </>
  );
}

/**
 * The trail inside a router, which has a history to lead back through: it starts with "← where you came from" when the
 * person came from a page the trail does not lead to, and names the screen, from its trail, for the next screen's way
 * back.
 *
 * @param props.trail - The screen's trail.
 */
function RoutedTrail({ trail }: { trail: Crumb[] }) {
  const navigate = useNavigate();
  const label = wayLabel(trail.map((crumb) => (typeof crumb.label === "string" ? crumb.label : null)));
  const came = useCameFrom(
    label,
    trail.flatMap((crumb) => (crumb.to ? [crumb.to] : [])),
  );

  if (!came) {
    return <Trail trail={trail} back={null} />;
  }

  // Back is the page as it was, scrolled and filled in; a new tab or window opens its address instead.
  const goBack = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      void navigate(-came.steps);
    }
  };

  const back = (
    <li className="came-from">
      <Link to={came.path} onClick={goBack} title={`Back to ${came.label}`}>
        <span aria-hidden="true">← </span>
        {came.label}
      </Link>
    </li>
  );

  return <Trail trail={trail} back={back} />;
}

/**
 * The steps of the trail. A phone has room for the way back and the screen, or without a way back for the last two
 * steps; the steps before them fold into "…", which opens them (ADR 0058). The folded steps and the "…" are both drawn,
 * and the stylesheet shows one or the other by the window's width.
 *
 * @param props.trail - The screen's trail.
 * @param props.back - "← where you came from", or null when there is none.
 */
function Trail({ trail, back }: { trail: Crumb[]; back: ReactNode }) {
  const folded = Math.max(0, trail.length - (back ? 1 : 2));

  return (
    <ol>
      {back}
      {trail.map((crumb, index) => (
        <Fragment key={index}>
          {folded > 0 && index === folded && <TrailFold steps={trail.slice(0, folded)} before={crumb.label} />}
          <li className={index < folded ? "folds" : undefined}>
            {crumb.to ? (
              <Link to={crumb.to}>{crumb.label}</Link>
            ) : index === trail.length - 1 ? (
              <span aria-current="page">{crumb.label}</span>
            ) : (
              crumb.label
            )}
          </li>
        </Fragment>
      ))}
    </ol>
  );
}

/**
 * The "…" a phone's trail shows in place of its middle steps: a button that opens them in a small menu. Escape or a
 * press outside closes it and gives the focus back to the button; a step closes it as it leads away.
 *
 * @param props.steps - The folded steps, from the top.
 * @param props.before - The first step still shown, which names the menu.
 */
function TrailFold({ steps, before }: { steps: Crumb[]; before: ReactNode }) {
  const { open, toggle, close, rootRef, buttonRef } = usePopover();
  const menuId = useId();
  const count = steps.length === 1 ? "1 more step" : `${steps.length} more steps`;

  return (
    <li className="trail-fold">
      <div className="trail-fold-wrap" ref={rootRef}>
        <button
          ref={buttonRef}
          type="button"
          aria-label={`Show ${count}`}
          title={`Show ${count}`}
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={toggle}
        >
          …
        </button>
        {open && (
          <div
            id={menuId}
            className="trail-fold-menu"
            role="dialog"
            aria-label={typeof before === "string" ? `Steps before ${before}` : "Steps before this one"}
          >
            <ol>
              {steps.map((crumb, index) => (
                <li key={index}>
                  {crumb.to ? (
                    <Link to={crumb.to} onClick={() => close()}>
                      {crumb.label}
                    </Link>
                  ) : (
                    crumb.label
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </li>
  );
}
