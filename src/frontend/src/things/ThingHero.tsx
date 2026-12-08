import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import { BlockArt, type BlockArtKind, type BlockArtTone } from "../ui/BlockArt";
import { FactIcon, type FactIconName } from "./FactIcon";
import { FollowButton } from "./FollowButton";
import { useIsAdmin } from "../session/useIsAdmin";
import { ThingEditSheet, type EditableThing, type EditTab } from "./ThingEditSheet";
import { readThingId } from "./thingId";
import { PinButton } from "./ThingParts";
import { takesDisplayName, useDisplayNames } from "./useDisplayNames";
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
  /** Whether the Edit sheet leads to it too, so an Admin, who has Edit, is not shown it twice (ADR 0072). */
  inEdit?: boolean;
}

/** Props for {@link ThingHero}. */
interface ThingHeroProps {
  /** What the picture shows. */
  kind: BlockArtKind;
  /** The thing's name, as telemetry names it; a display name given to it heads the page instead (ADR 0072). */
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
}

/**
 * The header of a thing's page (VEY-192, after the SQL Server's of VEY-88): its picture lit in its state with a glow
 * behind it, its name with one state pill, the line saying what needs the person, its facts with pictures, and on the
 * right the pin, Follow for the kinds a person can follow (ADR 0065), and the kind's own actions. Every kind wears it, in every look, so a thing reads the same wherever it
 * is opened. On a phone the actions wrap under the card.
 *
 * A thing with a display name is headed by it, with its name in telemetry under it (ADR 0072). An Admin edits the
 * thing from here: the pencil beside the name gives it a display name in place, and Edit (or the key E) opens the sheet
 * with its definitions over the page, kept in the address as `?edit=`.
 */
export function ThingHero({ kind, name, state, pin, line, facts, actions = [], children }: ThingHeroProps) {
  const tone: BlockArtTone = state?.tone === "warn" || state?.tone === "bad" ? state.tone : "ok";
  const shown = facts.filter((fact) => fact.text !== null && fact.text !== undefined && fact.text !== false);
  const ref = readThingId(pin);
  const editable: EditableThing | null = ref && takesDisplayName(ref.kind) ? { ...ref, kind: ref.kind } : null;
  const names = useDisplayNames();
  const displayName = editable ? names.nameOf(editable.kind, editable.name) : null;
  const mayEdit = useIsAdmin() && editable !== null;
  const [search, setSearch] = useSearchParams();
  const editTab = mayEdit ? (search.get("edit") as EditTab | null) : null;
  const [renaming, setRenaming] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);

  const openEdit = useCallback(
    (tab: EditTab) =>
      setSearch(
        (current) => {
          const next = new URLSearchParams(current);
          next.set("edit", tab);

          return next;
        },
        // Changing the tab of an open sheet replaces its entry, so Back closes the sheet rather than stepping tabs.
        { replace: search.has("edit") },
      ),
    [search, setSearch],
  );

  const closeEdit = useCallback(() => {
    setSearch(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("edit");

        return next;
      },
      { replace: true },
    );
    editButton.current?.focus();
  }, [setSearch]);

  // E opens the sheet, unless the person is typing or another dialog is open.
  useEffect(() => {
    if (!mayEdit || editTab !== null) {
      return;
    }

    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;

      if (
        event.key.toLowerCase() !== "e" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        target?.closest("input, textarea, select, [contenteditable='true'], [role=dialog]")
      ) {
        return;
      }

      event.preventDefault();
      openEdit("name");
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [mayEdit, editTab, openEdit]);

  return (
    <div className={`thing-hero ${tone}`}>
      <BlockArt kind={kind} tone={tone} />
      <div className="thing-hero-text">
        {/* The pill stands beside the heading, not in it, so the heading names the thing alone. */}
        <div className="thing-hero-title">
          {renaming && editable ? (
            <RenameInPlace thing={editable} current={displayName} onDone={() => setRenaming(false)} />
          ) : (
            <h1>{displayName ?? name}</h1>
          )}
          {state && <StatePill state={state} />}
          {mayEdit && !renaming && (
            <button
              type="button"
              className="thing-hero-pencil"
              aria-label={displayName ? "Change its display name" : "Give it a display name"}
              title={displayName ? "Change its display name" : "Give it a display name"}
              onClick={() => setRenaming(true)}
            >
              <FactIcon name="edit" size={13} />
            </button>
          )}
        </div>
        {displayName && (
          <span className="thing-hero-identity" title="Its name in telemetry">
            <FactIcon name="tag" size={12} />
            {name}
          </span>
        )}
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
        {actions
          .filter((action) => !(mayEdit && action.inEdit))
          .map((action) => (
            <Action key={action.label} action={action} />
          ))}
        {mayEdit && (
          <button
            ref={editButton}
            type="button"
            className="thing-hero-action thing-hero-edit"
            aria-keyshortcuts="E"
            title="Edit its name and definitions (E)"
            onClick={() => openEdit("name")}
          >
            <FactIcon name="edit" size={14} />
            Edit
          </button>
        )}
      </div>
      {editable && editTab !== null && (
        <ThingEditSheet thing={editable} tab={editTab} onTab={openEdit} onClose={closeEdit} />
      )}
    </div>
  );
}

/** Props for {@link RenameInPlace}. */
interface RenameInPlaceProps {
  /** The thing. */
  thing: EditableThing;
  /** Its display name now, or null. */
  current: string | null;
  /** Ends the renaming. */
  onDone: () => void;
}

/** The name as a field: Enter keeps it, Escape leaves it as it was. Blank takes the display name away. */
function RenameInPlace({ thing, current, onDone }: RenameInPlaceProps) {
  const names = useDisplayNames();
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState<string | null>(null);

  async function keep() {
    if (value.trim() === (current ?? "")) {
      onDone();

      return;
    }

    try {
      await names.setName(thing.kind, thing.name, value.trim() || null);
      onDone();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  return (
    <span className="thing-hero-rename">
      <input
        // The person asked for the field by clicking the pencil, so it takes the focus.
        autoFocus
        aria-label="Display name"
        value={value}
        maxLength={100}
        placeholder={thing.name}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void keep();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onDone();
          }
        }}
        onBlur={onDone}
      />
      {error && (
        <span className="thing-hero-rename-error" role="alert">
          {error}
        </span>
      )}
    </span>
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
