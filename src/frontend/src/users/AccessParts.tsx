import { Link } from "react-router";

import type { AreaLevelName, Team, TopologySystem } from "../api/types";
import { enforced } from "./accessCoverage";
import { AccessIcon } from "./AccessIcon";
import { blockIcon, blockLabel, levelLabels, sensitiveKinds } from "./accessWords";

/** Props for {@link TeamChip}. */
export interface TeamChipProps {
  /** The team's name. */
  name: string;
  /** The team's ID, to open it; a plain chip when left out. */
  id?: string;
  /** A quieter chip, for the "from" column and scope labels. */
  quiet?: boolean;
}

/**
 * A team as a chip with the people picture, as the effective-access mockup draws them; it opens the team when its ID
 * is known.
 *
 * @param props - The name, the ID, and whether the chip is quiet.
 * @returns The chip.
 */
export function TeamChip({ name, id, quiet = false }: TeamChipProps) {
  const className = quiet ? "acc-team-chip quiet" : "acc-team-chip";
  const content = (
    <>
      <AccessIcon name="people" size={13} />
      {name}
    </>
  );

  return id ? (
    <Link className={className} to={`/users/teams/${encodeURIComponent(id)}`}>
      {content}
    </Link>
  ) : (
    <span className={className}>{content}</span>
  );
}

/** Props for {@link LevelBadge}. */
export interface LevelBadgeProps {
  /** The level. */
  level: AreaLevelName;
}

/**
 * An area's level as a badge: View with the eye, Edit with the pencil, None as plain words.
 *
 * @param props - The level.
 * @returns The badge.
 */
export function LevelBadge({ level }: LevelBadgeProps) {
  if (level === "none") {
    return <span className="acc-level none">None</span>;
  }

  return (
    <span className={`acc-level ${level}`}>
      <AccessIcon name={level === "edit" ? "pencil" : "eye"} size={13} />
      {levelLabels[level]}
    </span>
  );
}

/** Props for {@link SensitiveIcons}. */
export interface SensitiveIconsProps {
  /** The team whose switches to show. */
  team: Pick<Team, "showSqlText" | "showLogBodies" | "showRequestDetails">;
}

/**
 * A team's three sensitive kinds as pictures, struck through when the team hides the kind, as the Teams list shows
 * them. The words are there for screen readers and on hover.
 *
 * @param props - The team.
 * @returns The pictures.
 */
export function SensitiveIcons({ team }: SensitiveIconsProps) {
  return (
    <span className="acc-sensitive-icons">
      {sensitiveKinds.map((kind) => {
        const shown = team[kind.key];
        const words = `${kind.label} ${shown ? "shown" : "hidden"}`;

        return (
          <span key={kind.kind} className={shown ? "acc-sens on" : "acc-sens off"} title={words}>
            <AccessIcon name={kind.icon} size={17} />
            <span className="visually-hidden">{words}</span>
          </span>
        );
      })}
    </span>
  );
}

/** Props for {@link ScopeChips}. */
export interface ScopeChipsProps {
  /** The environments, or null for every one. */
  environments: string[] | null;
  /** The systems and blocks, or null for every one. */
  blocks: string[] | null;
  /** The topology catalog's systems, for their names. */
  systems: TopologySystem[];
  /** How many chips of each kind to show before "+n"; every one when left out. */
  limit?: number;
}

/**
 * A scope as chips: the environments on one line and the blocks on the next, "All environments" and "All blocks" for
 * every one, and "+n" for the rest past the limit. The blocks show while the server enforces them ({@link enforced});
 * otherwise the environments stand alone.
 *
 * @param props - The scope, the systems, and the limit.
 * @returns The chips.
 */
export function ScopeChips({ environments, blocks, systems, limit }: ScopeChipsProps) {
  const cut = <T,>(items: T[]) => (limit === undefined ? items : items.slice(0, limit));
  const more = (items: unknown[]) => (limit !== undefined && items.length > limit ? items.length - limit : 0);

  return (
    <span className="acc-scope">
      <span className="acc-scope-line">
        {environments === null ? (
          <span className="acc-chip">
            <AccessIcon name="layers" size={13} />
            All environments
          </span>
        ) : environments.length === 0 ? (
          <span className="acc-chip warn">No environment</span>
        ) : (
          <>
            {cut(environments).map((environment) => (
              <span key={environment} className="acc-chip">
                <AccessIcon name="layers" size={13} />
                {environment}
              </span>
            ))}
            {more(environments) > 0 && <span className="acc-chip more">+{more(environments)}</span>}
          </>
        )}
      </span>
      {enforced.blocks && (
        <span className="acc-scope-line">
          {blocks === null ? (
            <span className="acc-chip">
              <AccessIcon name="system" size={13} />
              All blocks
            </span>
          ) : blocks.length === 0 ? (
            <span className="acc-chip warn">No block</span>
          ) : (
            <>
              {cut(blocks).map((block) => (
                <span key={block} className="acc-chip" title={block}>
                  <AccessIcon name={blockIcon(block)} size={13} />
                  {blockLabel(block, systems)}
                </span>
              ))}
              {more(blocks) > 0 && <span className="acc-chip more">+{more(blocks)}</span>}
            </>
          )}
        </span>
      )}
    </span>
  );
}
