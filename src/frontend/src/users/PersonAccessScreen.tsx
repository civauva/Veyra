import { useCallback, useEffect, useId, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { api } from "../api/client";
import type { TopologyCatalog, UserAccess, UserDetail } from "../api/types";
import { useAssistantPage } from "../assistant";
import { areaNames } from "../session/access";
import { useIsAdmin } from "../session/useIsAdmin";
import { useSession } from "../session/useSession";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { enforced } from "./accessCoverage";
import { AccessIcon } from "./AccessIcon";
import { LevelBadge, TeamChip } from "./AccessParts";
import { areaCounts, areaLabels, blockIcon, blockLabel, blockParts, firstName, sensitiveKinds } from "./accessWords";
import { Avatar } from "./Avatar";
import { ChangeTeamsDialog } from "./ChangeTeamsDialog";
import { personAssistant } from "./PersonAccessScreen.assistant";
import { useCatalog, useTeams } from "./useAccessData";
import { formatWhen } from "./userFormat";
import "./users.css";
import "./access.css";

/**
 * One person's effective access (VEY-134, approved mockup 3; ADR 0047): their teams, each area's level and the teams
 * that give it, the environments and blocks their teams cover together, which sensitive data they see, and how teams
 * add up. Simple shows the areas; Advanced adds where each comes from, the scope, and the sensitive data. Admins change
 * the person's teams here, and view Veyra as the person in a read-only preview. The blocks and the sensitive data show
 * while the server enforces them ({@link enforced}).
 */
export function PersonAccessScreen() {
  const { id = "" } = useParams();
  const admin = useIsAdmin();
  const { state, viewAs } = useSession();
  const myId = state.status === "signedIn" ? state.session.id : null;
  const navigate = useNavigate();
  const [mode] = useViewMode();
  const [starting, setStarting] = useState(false);
  const { teams, reload } = useTeams();
  const catalog = useCatalog();
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [access, setAccess] = useState<UserAccess | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const titleId = useId();

  useAssistantPage(personAssistant, null, null);

  const load = useCallback(() => {
    const controller = new AbortController();

    Promise.all([api.user(id, controller.signal), api.userAccess(id, controller.signal)])
      .then(([person, effective]) => {
        setDetail(person);
        setAccess(effective);
        setError(null);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
      });

    return controller;
  }, [id]);

  useEffect(() => {
    const controller = load();

    return () => controller.abort();
  }, [load]);

  // The whole app as the person sees it, read only, until the Admin exits the preview (ADR 0047).
  async function preview() {
    setStarting(true);
    setError(null);

    try {
      await viewAs(id);
      void navigate("/");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setStarting(false);
    }
  }

  const person = detail?.user ?? null;
  const name = person?.displayName ?? "Person";
  const first = firstName(name);
  const now = new Date();

  return (
    <main className="people acc-person-screen" data-view={mode}>
      <ScreenBar
        trail={[{ label: "Users & teams", to: "/users" }, { label: "People", to: "/users" }, { label: name }]}
        view
      />
      {error && (
        <p className="people-error" role="alert">
          {error}
        </p>
      )}
      {!person || !access ? (
        !error && <p className="person-loading">Loading…</p>
      ) : (
        <>
          <section
            className={`acc-card acc-person-head r-${person.role}`}
            aria-labelledby={titleId}
            data-assistant-part="head"
          >
            <Avatar id={person.id} name={person.displayName} size="large" />
            <div className="acc-person-who">
              <h1 id={titleId}>
                {person.displayName}
                <span className="acc-role">
                  <AccessIcon name="person" size={14} />
                  {person.role}
                </span>
              </h1>
              <p className="acc-person-mail">{person.email}</p>
              <p className="acc-person-teams">
                {access.teams.length > 0 ? (
                  <>
                    <span>Member of</span>
                    {access.teams.map((team) => (
                      <TeamChip key={team.id} id={team.id} name={team.name} />
                    ))}
                  </>
                ) : (
                  <span className={person.role === "Admin" ? "acc-hint" : "acc-hint warn"}>
                    <AccessIcon name="warn" size={14} />
                    {person.role === "Admin"
                      ? `In no team; as an Admin, ${first} sees everything.`
                      : `In no team: ${first} sees nothing until added to one.`}
                  </span>
                )}
                {teams?.some(
                  (team) =>
                    team.singleSignOnGroup !== null &&
                    team.members.some((member) => member.userId === person.id && member.fromGroup),
                ) && (
                  <span className="acc-group advanced-only">
                    <AccessIcon name="link" size={13} /> Single sign-on
                  </span>
                )}
              </p>
            </div>
            <div className="acc-person-actions">
              <span className="acc-person-buttons">
                {admin && teams && (
                  <button type="button" className="button" onClick={() => setChanging(true)}>
                    Change teams
                  </button>
                )}
                {admin && person.id !== myId && !person.disabled && (
                  <button
                    type="button"
                    className="button primary acc-view-as"
                    disabled={starting}
                    onClick={() => void preview()}
                  >
                    <AccessIcon name="eye" size={16} />
                    View as {first}
                  </button>
                )}
              </span>
              <small>Signed in {formatWhen(person.lastSignInAt, now).toLowerCase()}</small>
            </div>
          </section>

          <div className="acc-person-grid">
            <EffectiveAreas access={access} />
            <div className="acc-person-side">
              <ScopePanel access={access} first={first} catalog={catalog} />
              {enforced.sensitiveData && <SensitivePanel access={access} />}
              <section className="acc-card acc-add-up" data-assistant-part="add-up">
                <span className="acc-how-icon">
                  <AccessIcon name="layers" size={18} />
                </span>
                <div>
                  <h2>Teams add up: {first} gets the most any of their teams allows.</h2>
                  <p>Edit in one team beats View in another. The role caps it, and Admins always see everything.</p>
                  {teams && (
                    <GroupLine
                      groups={teams
                        .filter((team) => team.singleSignOnGroup && access.teams.some((one) => one.id === team.id))
                        .map((team) => team.singleSignOnGroup ?? "")}
                    />
                  )}
                </div>
              </section>
            </div>
          </div>

          {changing && teams && (
            <ChangeTeamsDialog
              person={person}
              teams={teams}
              onClose={() => setChanging(false)}
              onSaved={() => {
                setChanging(false);
                void reload();
                load();
              }}
            />
          )}
        </>
      )}
    </main>
  );
}

/** Props for {@link EffectiveAreas}. */
interface EffectiveAreasProps {
  /** The person's access. */
  access: UserAccess;
}

/** Each area with the person's level and, in the Advanced view, the teams that give it. */
function EffectiveAreas({ access }: EffectiveAreasProps) {
  const titleId = useId();
  const { open, edit } = areaCounts(access.access.areas);
  const admin = access.access.isAdmin;

  return (
    <section className="acc-card acc-effective" aria-labelledby={titleId} data-assistant-part="areas">
      <header className="acc-card-head">
        <h2 id={titleId}>
          Effective access{" "}
          <small>
            {open} of {areaNames.length} areas · {edit} can edit
          </small>
        </h2>
        <HelpTip label="Effective access">
          What this person may open, area by area: the highest level any of their teams gives, capped by their role. A
          Viewer only reads, whatever a team says. Admins have every area.
        </HelpTip>
      </header>
      <table className="acc-effective-table">
        <thead>
          <tr>
            <th scope="col">Area</th>
            <th scope="col">Access</th>
            <th scope="col" className="advanced-only">
              From
            </th>
          </tr>
        </thead>
        <tbody>
          {areaNames.map((area) => {
            const level = admin ? "edit" : (access.access.areas[area] ?? "none");
            const from = access.areaFrom[area] ?? [];

            return (
              <tr key={area} className={level === "none" ? "none" : undefined}>
                <th scope="row">
                  <span className="acc-area-cell">
                    <AccessIcon name={area} size={17} />
                    {areaLabels[area]}
                  </span>
                </th>
                <td>
                  <LevelBadge level={level} />
                </td>
                <td className="advanced-only">
                  {level === "none" ? (
                    <span className="acc-quiet">no team gives it</span>
                  ) : from.length === 0 ? (
                    <span className="acc-quiet">{admin ? "the Admin role" : "—"}</span>
                  ) : (
                    <span className="acc-from">
                      {from.map((team) => (
                        <TeamChip key={team} name={team} quiet />
                      ))}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** Props for {@link ScopePanel}. */
interface ScopePanelProps {
  /** The person's access. */
  access: UserAccess;
  /** Their first name, for the sentences. */
  first: string;
  /** The topology catalog, for the systems' names and sizes. */
  catalog: TopologyCatalog;
}

/**
 * The environments and blocks the person's teams cover together, each with the teams that give it; the blocks while
 * the server enforces them ({@link enforced}).
 */
function ScopePanel({ access, first, catalog }: ScopePanelProps) {
  const titleId = useId();
  const environments = access.access.environments;
  const blocks = enforced.blocks ? access.access.blocks : null;
  const fromOf = (item: string) => access.scopeFrom[item] ?? [];
  const countIn = (systemId: string) => catalog.nodes.filter((node) => node.system === systemId).length;
  const labelOf = (block: string) => {
    const parts = blockParts(block);

    return parts.kind === "system"
      ? `${blockLabel(block, catalog.systems)} · ${countIn(parts.name)} blocks`
      : blockLabel(block, catalog.systems);
  };

  return (
    <section className="acc-card acc-person-scope advanced-only" aria-labelledby={titleId} data-assistant-part="scope">
      <header className="acc-card-head">
        <h2 id={titleId}>Scope</h2>
        <HelpTip label="Scope">
          The {enforced.blocks ? "environments and blocks" : "environments"} {first}&apos;s teams cover together, each
          with the teams that give it. Anything else does not exist for {first}: the server leaves it out of every
          answer.
        </HelpTip>
        <small className="acc-card-aside">what their teams cover together</small>
      </header>
      <h3 className="acc-cap">Environments</h3>
      <p className="acc-labelled-chips">
        {environments === null ? (
          <span className="acc-chip">
            <AccessIcon name="layers" size={13} />
            Every environment
          </span>
        ) : environments.length === 0 ? (
          <span className="acc-hint warn">None</span>
        ) : (
          environments.map((environment) => (
            <span key={environment} className="acc-labelled">
              <b>
                <AccessIcon name="layers" size={13} />
                {environment}
              </b>
              <span>{fromOf(environment).join(", ")}</span>
            </span>
          ))
        )}
      </p>
      {enforced.blocks && (
        <>
          <h3 className="acc-cap">Blocks{blocks !== null ? ` · ${blocks.length}` : ""}</h3>
          <p className="acc-labelled-chips">
            {blocks === null ? (
              <span className="acc-chip">
                <AccessIcon name="system" size={13} />
                Every block
              </span>
            ) : blocks.length === 0 ? (
              <span className="acc-hint warn">None</span>
            ) : (
              blocks.map((block) => (
                <span key={block} className="acc-labelled" title={block}>
                  <b>
                    <AccessIcon name={blockIcon(block)} size={13} />
                    {labelOf(block)}
                  </b>
                  <span>{fromOf(block).join(", ")}</span>
                </span>
              ))
            )}
          </p>
        </>
      )}
      {(environments !== null || blocks !== null) && (
        <p className="acc-hint">
          <AccessIcon name="info" size={14} /> Everything else does not exist for {first}.
        </p>
      )}
    </section>
  );
}

/** Props for {@link SensitivePanel}. */
interface SensitivePanelProps {
  /** The person's access. */
  access: UserAccess;
}

/** Which sensitive kinds the person sees, and the teams that show each. */
function SensitivePanel({ access }: SensitivePanelProps) {
  const titleId = useId();

  return (
    <section
      className="acc-card acc-person-sensitive advanced-only"
      aria-labelledby={titleId}
      data-assistant-part="sensitive"
    >
      <header className="acc-card-head">
        <h2 id={titleId}>Sensitive data</h2>
        <HelpTip label="Sensitive data">
          A kind is shown when any of the person&apos;s teams shows it. Hidden values are replaced on the server, so
          they never reach the browser.
        </HelpTip>
      </header>
      <ul className="acc-sensitive-rows">
        {sensitiveKinds.map((kind) => {
          const from = access.sensitiveFrom[kind.kind] ?? [];
          const shown = access.access.isAdmin || access.access[kind.key];

          return (
            <li key={kind.kind}>
              <span className="acc-switch-icon">
                <AccessIcon name={kind.icon} size={17} />
              </span>
              <b>{kind.label}</b>
              <span className={shown ? "acc-state shown" : "acc-state hidden"}>
                <AccessIcon name={shown ? "eye" : "lock"} size={13} />
                {shown ? "Shown" : "Hidden"}
              </span>
              <small>
                {shown ? (from.length > 0 ? `from ${from.join(", ")}` : "the Admin role") : "no team allows it"}
              </small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Props for {@link GroupLine}. */
interface GroupLineProps {
  /** The single sign-on groups the person's teams follow. */
  groups: string[];
}

/** The groups the person's teams follow, when any do. */
function GroupLine({ groups }: GroupLineProps) {
  if (groups.length === 0) {
    return null;
  }

  return (
    <p className="acc-add-up-groups advanced-only">
      <AccessIcon name="link" size={14} /> Their teams follow the single sign-on{" "}
      {groups.length === 1 ? "group" : "groups"} {groups.join(" and ")}.
    </p>
  );
}
