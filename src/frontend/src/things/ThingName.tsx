import type { ReactNode } from "react";

import type { DisplayNameKind } from "../api/types";
import { readThingId, thingLabel, type ThingRef } from "./thingId";
import { takesDisplayName, useDisplayNames } from "./useDisplayNames";
import "./thingName.css";

/** Props for {@link ThingName}. */
interface ThingNameProps {
  /** The thing's kind. */
  kind: DisplayNameKind;
  /** Its name in telemetry, as its id holds it, such as `microsoft.sql_server sql-01` or `web-01/shop-api`. */
  name: string;
  /** What is shown when it has no display name; its name by default. */
  children?: ReactNode;
  /**
   * How the name in telemetry is shown beside a display name: `under` it, smaller, as lists show it; or only in a
   * `title`, where a drawing has room for one line.
   */
  telemetry?: "under" | "title";
}

/**
 * A thing's name wherever it is named (ADR 0072): its display name when it has one, with its name in telemetry under
 * it; otherwise what it was called before. Every list, pin and drawing uses it, so they all say the same.
 *
 * @param props - The thing, what to show without a display name, and where the name in telemetry goes.
 * @returns The name.
 */
export function ThingName({ kind, name, children, telemetry = "under" }: ThingNameProps) {
  const displayName = useDisplayNames().nameOf(kind, name);
  const plain = children ?? name;

  if (displayName === null) {
    return <>{plain}</>;
  }

  return telemetry === "title" ? (
    <span className="thing-name" title={name}>
      {displayName}
    </span>
  ) : (
    <span className="thing-name stacked">
      <span>{displayName}</span>
      <small className="thing-name-telemetry">{plain}</small>
    </span>
  );
}

/**
 * A thing read from its id, named the way people say it: its display name, or its label (`SQL Server sql-01`). For
 * the sidebar's pins and menus, which have one line: the name in telemetry is in the title.
 *
 * @param props.thing - The thing.
 */
export function ThingLabel({ thing }: { thing: ThingRef }) {
  return takesDisplayName(thing.kind) ? (
    <ThingName kind={thing.kind} name={thing.name} telemetry="title">
      {thingLabel(thing)}
    </ThingName>
  ) : (
    <>{thingLabel(thing)}</>
  );
}

/**
 * A drawn block's label by its thing id, for drawings that need a string: its display name, or the given fallback.
 *
 * @returns A function from the block's id and its own label to what is drawn.
 */
export function useBlockName(): (id: string, fallback: string) => string {
  const names = useDisplayNames();

  return (id, fallback) => {
    const thing = readThingId(id);

    return thing && takesDisplayName(thing.kind) ? (names.nameOf(thing.kind, thing.name) ?? fallback) : fallback;
  };
}
