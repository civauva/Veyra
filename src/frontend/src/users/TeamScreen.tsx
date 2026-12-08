import { useEffect, useId, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { api } from "../api/client";
import type { Team, TopologyCatalog, UserSummary } from "../api/types";
import { useAssistantPage } from "../assistant";
import { areaNames, mayReach } from "../session/access";
import { useIsAdmin } from "../session/useIsAdmin";
import { useSession } from "../session/useSession";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { enforced } from "./accessCoverage";
import { AccessIcon } from "./AccessIcon";
import { areaCounts, areaLabels, blankTeam, blockParts, requestOf, sensitiveKinds, teamChanges } from "./accessWords";
import { RecentChanges } from "./RecentChanges";
import { TeamAreas, TeamSensitive } from "./TeamAreas";
import { TeamMembers } from "./TeamMembers";
import { TeamScope } from "./TeamScope";
import { teamAssistant } from "./TeamScreen.assistant";
import { useCatalog, useTeams } from "./useAccessData";
import "./users.css";
import "./access.css";

/**
 * One team (VEY-134, approved mockup 2; ADR 0047): its members and single sign-on group, its scope, its areas, its
 * sensitive data, and whether it keeps its members to the Simple view, with what its members see beside them. Changes
 * wait in a bar until saved, and every saved change is written to the audit trail. `/users/teams/new` makes a team.
 * Admins change it; anyone else whose teams open Users reads it. The blocks of the scope and the sensitive data show
 * while the server enforces them ({@link enforced}); otherwise the editor sends them back as it loaded them.
 */
export function TeamScreen() {
  const { id = "new" } = useParams();
  const isNew = id === "new";
  const navigate = useNavigate();
  const { teams, error, reload } = useTeams();
  const catalog = useCatalog();
  const [people, setPeople] = useState<UserSummary[] | null>(null);
  const [version, setVersion] = useState(0);
  const [mode] = useViewMode();

  useAssistantPage(teamAssistant, null, null);

  useEffect(() => {
    const controller = new AbortController();

    api
      .listUsers({ search: "", show: "everyone" }, controller.signal)
      .then((list) => setPeople(list.people))
      .catch(() => setPeople([]));

    return () => controller.abort();
  }, []);

  const original = isNew ? blankTeam : (teams?.find((team) => team.id === id) ?? null);
  const name = isNew ? "New team" : (original?.name ?? "Team");

  return (
    <main className="people acc-team-screen" data-view={mode}>
      <ScreenBar
        trail={[
          { label: "Users & teams", to: "/users" },
          { label: "Teams", to: "/users?section=teams" },
          { label: name },
        ]}
        view
      />
      {error && (
        <p className="people-error" role="alert">
          {error}
        </p>
      )}
      {teams && people && !original && <p className="people-empty">There is no such team; it may have been deleted.</p>}
      {teams && people && original && (
        <TeamEditor
          key={`${id}-${version}`}
          original={original}
          isNew={isNew}
          teams={teams}
          people={people}
          catalog={catalog}
          onSaved={async (savedId) => {
            await reload();
            setVersion((now) => now + 1);

            if (isNew) {
              void navigate(`/users/teams/${encodeURIComponent(savedId)}`, { replace: true });
            }
          }}
          onDeleted={() => void navigate("/users?section=teams")}
        />
      )}
      {(!teams || !people) && !error && <p className="person-loading">Loading…</p>}
    </main>
  );
}

/** Props for {@link TeamEditor}. */
interface TeamEditorProps {
  /** The team as saved, or the blank team for a new one. */
  original: Team;
  /** Whether the team is new, not yet saved. */
  isNew: boolean;
  /** Every team. */
  teams: Team[];
  /** Everyone. */
  people: UserSummary[];
  /** The topology catalog. */
  catalog: TopologyCatalog;
  /** Called after a save with the team's ID, once the team and its members are written. */
  onSaved(id: string): Promise<void>;
  /** Called after the team was deleted. */
  onDeleted(): void;
}

/** The team editor itself, holding the edited copy until it is saved or cancelled. */
function TeamEditor({ original, isNew, teams, people, catalog, onSaved, onDeleted }: TeamEditorProps) {
  const { state } = useSession();
  const admin = useIsAdmin();
  const readOnly = !admin;
  const mayReadAudit = state.status === "signedIn" && mayReach(state.session, "audit-trail");
  const navigate = useNavigate();
  const barId = useId();
  const [draft, setDraft] = useState<Team>(original);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Cancel starts the members card afresh, so the group it holds as typed goes back too.
  const [resets, setResets] = useState(0);
  const saved = isNew ? null : original;
  const changes = teamChanges(original, draft, people);
  const dirty = isNew || changes.length > 0;
  const teamName = draft.name.trim() || (isNew ? "the new team" : original.name);

  function change(update: Partial<Team>) {
    setDraft((now) => ({ ...now, ...update }));
  }

  async function save() {
    setBusy(true);
    setProblem(null);

    try {
      const request = requestOf({
        ...draft,
        name: draft.name.trim(),
        description: draft.description?.trim() ? draft.description.trim() : null,
        singleSignOnGroup: draft.singleSignOnGroup?.trim() ? draft.singleSignOnGroup.trim() : null,
      });
      const fieldsChanged = changes.some((line) => !/ (added|removed)$/.test(line));
      let teamId = original.id;

      if (isNew) {
        teamId = (await api.createTeam(request)).id;
      } else if (fieldsChanged) {
        await api.updateTeam(teamId, request);
      }

      // Members are a person's teams on the server: each person added or removed keeps their other teams.
      const before = new Set(original.members.map((member) => member.userId));
      const after = new Set(draft.members.map((member) => member.userId));
      const moved = [...after].filter((one) => !before.has(one)).concat([...before].filter((one) => !after.has(one)));

      for (const userId of moved) {
        const current = (await api.userAccess(userId)).teams.map((team) => team.id);
        const next = after.has(userId) ? [...new Set([...current, teamId])] : current.filter((one) => one !== teamId);
        await api.setUserTeams(userId, next);
      }

      await onSaved(teamId);
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setProblem(null);

    try {
      await api.deleteTeam(original.id);
      onDeleted();
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  }

  return (
    <>
      <header className="acc-team-head" data-assistant-part="head">
        <Link className="acc-back" to="/users?section=teams" aria-label="Back to teams">
          <AccessIcon name="back" size={20} />
        </Link>
        <div className="acc-team-title">
          <div className="acc-title-row">
            <h1 className="acc-name">
              {readOnly ? (
                draft.name
              ) : (
                <input
                  aria-label="Team name"
                  value={draft.name}
                  maxLength={100}
                  placeholder="Name the team"
                  onChange={(event) => change({ name: event.target.value })}
                />
              )}
            </h1>
            <span className="acc-kind">{original.builtIn ? "Built-in team" : "Team"}</span>
          </div>
          {readOnly ? (
            <p className="acc-team-sub">
              {draft.description ?? "No description"}
              {draft.singleSignOnGroup && (
                <span className="advanced-only"> · members follow the group {draft.singleSignOnGroup}</span>
              )}
            </p>
          ) : (
            <input
              className="acc-team-sub"
              aria-label="Description"
              value={draft.description ?? ""}
              maxLength={500}
              placeholder="What the team is for"
              onChange={(event) => change({ description: event.target.value })}
            />
          )}
        </div>
        {admin && !isNew && !original.builtIn && (
          <div className="acc-delete">
            {confirmDelete ? (
              <>
                <span>Delete {original.name}? Its members lose what it gave them.</span>
                <button type="button" className="button danger" disabled={busy} onClick={() => void remove()}>
                  Delete
                </button>
                <button type="button" className="button quiet" onClick={() => setConfirmDelete(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" className="button acc-danger-outline" onClick={() => setConfirmDelete(true)}>
                <AccessIcon name="trash" size={16} />
                Delete team
              </button>
            )}
          </div>
        )}
      </header>

      <div className="acc-editor">
        <div className="acc-editor-col">
          <TeamMembers
            key={resets}
            draft={draft}
            saved={saved}
            teams={teams}
            people={people}
            readOnly={readOnly}
            onAdd={(userId) => change({ members: [...draft.members, { userId, fromGroup: false }] })}
            onRemove={(userId) => change({ members: draft.members.filter((member) => member.userId !== userId) })}
            onGroup={(group) => change({ singleSignOnGroup: group })}
          />
          <TeamAreas
            draft={draft}
            saved={saved}
            readOnly={readOnly}
            onLevel={(area, level) => change({ areas: { ...draft.areas, [area]: level } })}
            onSimpleOnly={(on) => change({ simpleOnly: on })}
          />
        </div>
        <div className="acc-editor-col advanced-only" data-assistant-part="scope">
          <TeamScope
            draft={draft}
            catalog={catalog}
            readOnly={readOnly}
            onEnvironments={(environments) => change({ environments })}
            onBlocks={(blocks) => change({ blocks })}
          />
          {enforced.sensitiveData && (
            <TeamSensitive
              draft={draft}
              saved={saved}
              readOnly={readOnly}
              onSwitch={(key, on) => change({ [key]: on })}
            />
          )}
          {!isNew && <RecentChanges mayRead={mayReadAudit} team={original.name} />}
        </div>
        <div className="acc-editor-side">
          <TeamSees draft={draft} name={teamName} catalog={catalog} />
          {!readOnly && dirty && (
            <section className="acc-unsaved" aria-labelledby={barId} data-assistant-part="save">
              <h2 id={barId}>
                <i className="acc-changed-dot" aria-hidden="true" />
                {isNew ? "Not saved yet" : `${changes.length} unsaved ${changes.length === 1 ? "change" : "changes"}`}
              </h2>
              {changes.length > 0 && <p>{changes.join(" · ")}</p>}
              {problem && (
                <p className="people-error" role="alert">
                  {problem}
                </p>
              )}
              <div className="acc-unsaved-buttons">
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => {
                    if (isNew) {
                      void navigate("/users?section=teams");
                    } else {
                      setDraft(original);
                      setResets((now) => now + 1);
                      setProblem(null);
                    }
                  }}
                >
                  Cancel
                </button>
                <button type="button" className="button primary" disabled={busy} onClick={() => void save()}>
                  <AccessIcon name="save" size={16} />
                  {busy ? "Saving…" : "Save"}
                </button>
              </div>
            </section>
          )}
          {!readOnly && problem && !dirty && (
            <p className="people-error" role="alert">
              {problem}
            </p>
          )}
          <p className="acc-audited">
            <AccessIcon name="shield" size={15} />
            {readOnly
              ? "Only Admins change teams. Every change is recorded in the audit trail."
              : "Saved changes are recorded in the audit trail."}
          </p>
        </div>
      </div>
    </>
  );
}

/** Props for {@link TeamSees}. */
interface TeamSeesProps {
  /** The team as edited. */
  draft: Team;
  /** Its name, for the heading. */
  name: string;
  /** The topology catalog, for how many blocks the systems hold. */
  catalog: TopologyCatalog;
}

/**
 * What the team's members see with the changes not yet saved: blocks, environments, areas, and sensitive kinds, each
 * in a line, so an Admin sees the effect before saving. Blocks and sensitive kinds show while the server enforces them
 * ({@link enforced}).
 */
function TeamSees({ draft, name, catalog }: TeamSeesProps) {
  const titleId = useId();
  const { open, edit } = areaCounts(draft.areas);
  const editable = areaNames.filter((area) => draft.areas[area] === "edit").map((area) => areaLabels[area]);
  const shown = sensitiveKinds.filter((kind) => draft[kind.key]);
  const hidden = sensitiveKinds.filter((kind) => !draft[kind.key]);
  const blocks = draft.blocks ?? [];
  const kinds = new Map<string, number>();

  for (const block of blocks) {
    const { kind } = blockParts(block);
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }

  const total =
    blocks.filter((block) => !block.startsWith("system:")).length +
    blocks
      .filter((block) => block.startsWith("system:"))
      .reduce((sum, block) => sum + catalog.nodes.filter((node) => `system:${node.system}` === block).length, 0);
  const kindWords = [...kinds.entries()]
    .map(([kind, count]) => `${count} ${kind}${count === 1 ? "" : "s"}`)
    .join(" · ");

  return (
    <section className="acc-card acc-sees" aria-labelledby={titleId} data-assistant-part="sees">
      <header className="acc-card-head">
        <h2 id={titleId}>
          What {name} sees <small>with these changes</small>
        </h2>
        <HelpTip label="What the team sees">
          The team&apos;s access as it will be once saved. Each member gets at least this; another team can add to it,
          and their role caps what they may change.
        </HelpTip>
      </header>
      <ul className="acc-sees-list">
        {enforced.blocks && (
          <li className="advanced-only">
            <span className="acc-how-icon">
              <AccessIcon name="system" size={18} />
            </span>
            <span>
              <b>{draft.blocks === null ? "All blocks" : `${total} ${total === 1 ? "block" : "blocks"}`}</b>
              <small>
                {draft.blocks === null ? "every system and block, new ones too" : kindWords || "none chosen"}
              </small>
            </span>
          </li>
        )}
        <li className="advanced-only">
          <span className="acc-how-icon">
            <AccessIcon name="layers" size={18} />
          </span>
          <span>
            <b>
              {draft.environments === null
                ? "All environments"
                : `${draft.environments.length} ${draft.environments.length === 1 ? "environment" : "environments"}`}
            </b>
            <small>
              {draft.environments === null ? "new ones too" : draft.environments.join(" · ") || "none chosen"}
            </small>
          </span>
        </li>
        <li>
          <span className="acc-how-icon">
            <AccessIcon name="service" size={18} />
          </span>
          <span>
            <b>
              {open} {open === 1 ? "area" : "areas"}
            </b>
            <small>
              {edit === 0 ? (open === 0 ? "no screen opens" : "view only") : `${edit} can edit: ${editable.join(", ")}`}
            </small>
          </span>
        </li>
        {enforced.sensitiveData && (
          <li className="advanced-only">
            <span className="acc-how-icon">
              <AccessIcon name="lock" size={18} />
            </span>
            <span>
              <b>{shown.length} of 3 sensitive kinds</b>
              <small>
                {hidden.length === 0
                  ? "all shown"
                  : `${hidden.map((kind) => kind.short).join(", ")} ${hidden.length === 1 ? "is" : "are"} hidden`}
              </small>
            </span>
          </li>
        )}
        {draft.simpleOnly && (
          <li>
            <span className="acc-how-icon">
              <AccessIcon name="eye" size={18} />
            </span>
            <span>
              <b>Simple view only</b>
              <small>Advanced and its tabs stay closed</small>
            </span>
          </li>
        )}
      </ul>
    </section>
  );
}
