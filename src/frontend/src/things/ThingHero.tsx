import type { ReactNode } from "react";
import { Link } from "react-router";

import { BlockArt, type BlockArtKind, type BlockArtTone } from "../ui/BlockArt";
import { FactIcon, type FactIconName } from "./FactIcon";
import { FollowButton } from "./FollowButton";
import { PinButton } from "./ThingParts";
import "./thingHero.css";

/** How a thing stands, as its header's pill says it: fine, a warning, critical, running or waiting, or paused. */
export type HeroTone = BlockArtTone | "run" | "off";

/** The pill beside a thing's name. */
export interface HeroState {
  /** Its colour. */
  tone: HeroTone;
  /** What it says, such as `Healthy`, `Warning · 1 open`, or `Last run failed`. */
  words: string;
  /** Where it leads, such as the thing's open alerts; a pill without one is words only. */
  to?: string;
}

/** One fact under a thing's name, with its picture. */
export interface HeroFact {
  /** Its picture. */
  icon: FactIconName;
  /** What it says; a fact without words, such as one not read yet, is left out. */
  text: ReactNode;
  /** Whether only Advanced shows it (`advanced-only`). */
  advanced?: boolean;
}

/** One of a kind's own actions, after the pin. */
export interface HeroAction {
  /** What it says. */
  label: string;
  /** Its picture. */
  icon?: FactIconName;
  /** Where it leads; an action with an address is a link. */
  to?: string;
  /** What it does; an action without an address is a button. */
  onClick?: () => void;
  /** Whether it is the page's main action, filled with the accent. At most one is. */
  primary?: boolean;
  /** Whether only Advanced shows it. */
  advanced?: boolean;
}

/** Props for {@link ThingHero}. */
interface ThingHeroProps {
  /** What the picture shows. */
  kind: BlockArtKind;
  /** The thing's name. */
  name: ReactNode;
  /** The pill beside the name; null until it is known. */
  state: HeroState | null;
  /** The thing's id for its pin and its Follow (ADR 0065), `kind:environment:name`. */
  pin: string;
  /** The line under the name, saying what needs the person (`ThingLine`). */
  line?: ReactNode;
  /** The facts under the line: up to four in Simple, more in Advanced. */
  facts: HeroFact[];
  /** The kind's own actions, after the pin. */
  actions?: HeroAction[];
  /** More lines after the facts, such as what an uptime check watches. */
  children?: ReactNode;
  /** A mark before the name, such as the Assistant's number for the part (ADR 0070); shown only when given. */
  mark?: ReactNode;
}

/**
 * The header of a thing's page (VEY-192, after the SQL Server's of VEY-88): its picture lit in its state with a glow
 * behind it, its name with one state pill, the line saying what needs the person, its facts with pictures, and on the
 * right the pin, Follow for the kinds a person can follow (ADR 0065), and the kind's own actions. Every kind wears it, in every look, so a thing reads the same wherever it
 * is opened. On a phone the actions wrap under the card.
 */
export function ThingHero({ kind, name, state, pin, line, facts, actions = [], children, mark }: ThingHeroProps) {
  const tone: BlockArtTone = state?.tone === "warn" || state?.tone === "bad" ? state.tone : "ok";
  const shown = facts.filter((fact) => fact.text !== null && fact.text !== undefined && fact.text !== false);

  return (
    <div className={`thing-hero ${tone}`}>
      <BlockArt kind={kind} tone={tone} />
      <div className="thing-hero-text">
        {/* The pill stands beside the heading, not in it, so the heading names the thing alone. */}
        <div className="thing-hero-title">
          {mark}
          <h1>{name}</h1>
          {state && <StatePill state={state} />}
        </div>
        {line}
        {shown.length > 0 && (
          <ul className="thing-hero-facts" aria-label="Facts">
            {shown.map((fact, index) => (
              <li key={`${fact.icon}-${index}`} className={fact.advanced ? "advanced-only" : undefined}>
                <FactIcon name={fact.icon} />
                <span>{fact.text}</span>
              </li>
            ))}
          </ul>
        )}
        {children}
      </div>
      <div className="thing-hero-actions" role="group" aria-label="Actions">
        <PinButton id={pin} />
        <FollowButton id={pin} />
        {actions.map((action) => (
          <Action key={action.label} action={action} />
        ))}
      </div>
    </div>
  );
}

/** The state pill: a link to what it is about when it has one, words otherwise. */
function StatePill({ state }: { state: HeroState }) {
  const className = `thing-hero-state ${state.tone}`;
  const content = (
    <>
      {state.tone === "ok" && <FactIcon name="check" size={11} />}
      {state.words}
    </>
  );

  return state.to ? (
    <Link className={className} to={state.to}>
      {content}
    </Link>
  ) : (
    <span className={className}>{content}</span>
  );
}

/** One of the kind's actions, as a link or a button. */
function Action({ action }: { action: HeroAction }) {
  const className = ["thing-hero-action", action.primary ? "primary" : "", action.advanced ? "advanced-only" : ""]
    .filter(Boolean)
    .join(" ");
  const content = (
    <>
      {action.icon && <FactIcon name={action.icon} size={14} />}
      {action.label}
    </>
  );

  return action.to ? (
    <Link className={className} to={action.to}>
      {content}
    </Link>
  ) : (
    <button type="button" className={className} onClick={action.onClick}>
      {content}
    </button>
  );
}
