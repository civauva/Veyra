import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { api } from "../api/client";
import type { SecondFactorPolicy, UserList, UserShow, UserSummary } from "../api/types";
import { useAssistantPage } from "../assistant";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { mayReach } from "../session/access";
import { useIsAdmin } from "../session/useIsAdmin";
import { useSession } from "../session/useSession";
import { AccessIcon } from "./AccessIcon";
import { teamsOf } from "./accessWords";
import { AddUserPanel } from "./AddUserPanel";
import { PersonBadge } from "./PersonBadge";
import { PersonPanel, type PersonTab } from "./PersonPanel";
import { Posture } from "./Posture";
import { RoleBar } from "./RoleBar";
import { TeamsList } from "./TeamsList";
import { useCatalog, useTeams } from "./useAccessData";
import { usersAssistant } from "./UsersScreen.assistant";
import "./users.css";
import "./access.css";

const tabs: PersonTab[] = ["overview", "signins", "sessions", "history"];

/**
 * Users & teams (ADR 0011, ADR 0047): who can sign in and how well their accounts are protected, and the teams that
 * decide what each person sees and may change. People has a security strip with the second-factor rule, the roles as
 * one bar, a badge per person with their teams, and the selected person in a panel; Teams lists every team. The tab,
 * the selected person, and the person's tab live in the URL, so a link opens the same view. People whose teams open
 * Users read it all; only Admins change anything.
 */
export function UsersScreen() {
  const { state } = useSession();
  const session = state.status === "signedIn" ? state.session : null;
  const myId = session?.id ?? null;
  const admin = useIsAdmin();
  const [mode] = useViewMode();
  const [params, setParams] = useSearchParams();
  const section = params.get("section") === "teams" ? "teams" : "people";
  const { teams, error: teamsError, reload: reloadTeams } = useTeams();
  const catalog = useCatalog();
  const [everyone, setEveryone] = useState<UserSummary[]>([]);
  const selected = params.get("person");
  const tabParam = params.get("tab");
  const tab: PersonTab = tabs.includes(tabParam as PersonTab) ? (tabParam as PersonTab) : "overview";
  const filterName = useId();
  const [list, setList] = useState<UserList | null>(null);
  const [policy, setPolicy] = useState<SecondFactorPolicy | null>(null);
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<UserShow>("everyone");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = new Date();

  const asking = useRef<AbortController | null>(null);

  useAssistantPage(usersAssistant, null, null);

  // The server applies the search and the chip, and counts every figure (VEY-67). A newer question cancels an older
  // one, and the last answer stays on screen until the new one arrives.
  const load = useCallback(() => {
    asking.current?.abort();
    const controller = new AbortController();
    asking.current = controller;

    return Promise.all([api.listUsers({ search, show }, controller.signal), api.secondFactorPolicy()])
      .then(([answer, current]) => {
        if (!controller.signal.aborted) {
          setList(answer);

          // The unfiltered list names the members of the teams and finds the people in none.
          if (!search.trim() && show === "everyone") {
            setEveryone(answer.people);
          }

          setPolicy(current.requiredFor);
          setError(null);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(messageOf(failure));
        }
      });
  }, [search, show]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => () => asking.current?.abort(), []);

  function openSection(next: "people" | "teams") {
    const changed = new URLSearchParams(params);

    if (next === "teams") {
      changed.set("section", "teams");
      changed.delete("person");
      changed.delete("tab");
    } else {
      changed.delete("section");
    }

    setParams(changed, { replace: true });
  }

  function open(id: string | null, nextTab: PersonTab = "overview") {
    const changed = new URLSearchParams(params);

    if (id) {
      changed.set("person", id);
    } else {
      changed.delete("person");
    }

    if (id && nextTab !== "overview") {
      changed.set("tab", nextTab);
    } else {
      changed.delete("tab");
    }

    setParams(changed, { replace: true });
  }

  async function choosePolicy(next: SecondFactorPolicy) {
    const before = policy;
    setPolicy(next);

    try {
      setPolicy((await api.setSecondFactorPolicy(next)).requiredFor);
    } catch (failure) {
      setPolicy(before);
      setError(messageOf(failure));
    }
  }

  const shown = list?.people ?? [];
  const counts: Record<UserShow, number> = {
    everyone: list?.counts.everyone ?? 0,
    nofactor: list?.counts.noFactor ?? 0,
    locked: list?.counts.locked ?? 0,
    off: list?.counts.off ?? 0,
  };

  return (
    <main className="people" data-view={mode}>
      <ScreenBar
        trail={[{ label: "Users & teams", to: "/users" }, { label: section === "teams" ? "Teams" : "People" }]}
        view
      />
      <div className="people-head">
        <div>
          <div className="acc-title-row">
            <h1>Users &amp; teams</h1>
            <div className="acc-tabs" role="tablist" aria-label="Users and teams" data-assistant-part="tabs">
              {(
                [
                  ["people", "People", list?.posture.people],
                  ["teams", "Teams", teams?.length],
                ] as const
              ).map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`users-tab-${key}`}
                  aria-selected={section === key}
                  aria-controls={`users-pane-${key}`}
                  tabIndex={section === key ? 0 : -1}
                  onClick={() => openSection(key)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                      event.preventDefault();
                      const next = key === "people" ? "teams" : "people";
                      openSection(next);
                      document.getElementById(`users-tab-${next}`)?.focus();
                    }
                  }}
                >
                  {label}
                  {count !== undefined && (
                    <>
                      {" "}
                      <em>{count}</em>
                    </>
                  )}
                </button>
              ))}
            </div>
          </div>
          <p>Teams decide what each person sees and may change. Admins always see everything.</p>
        </div>
        {admin &&
          (section === "teams" ? (
            <Link className="button primary acc-new" to="/users/teams/new">
              <AccessIcon name="plus" size={16} />
              New team
            </Link>
          ) : (
            <button type="button" className="button primary" onClick={() => setAdding(true)}>
              + Add user
            </button>
          ))}
      </div>

      {(error ?? teamsError) && (
        <p className="people-error" role="alert">
          {error ?? teamsError}
        </p>
      )}

      {section === "teams" && teams && (
        <div role="tabpanel" id="users-pane-teams" aria-labelledby="users-tab-teams">
          <TeamsList
            teams={teams}
            people={everyone}
            systems={catalog.systems}
            admin={admin}
            mayReadAudit={session ? mayReach(session, "audit-trail") : false}
            mayOpenSettings={session ? mayReach(session, "settings") : false}
            onChanged={() => {
              void reloadTeams();
              void load();
            }}
          />
        </div>
      )}

      {section === "people" && list && (
        <div
          className={selected ? "people-layout open" : "people-layout"}
          role="tabpanel"
          id="users-pane-people"
          aria-labelledby="users-tab-people"
        >
          <div className="people-main">
            <Posture
              posture={list.posture}
              policy={policy}
              mayChange={admin}
              onPolicy={(next) => void choosePolicy(next)}
            />
            <RoleBar roles={list.roles} />

            <div className="people-toolbar" data-assistant-part="filters">
              <input
                type="search"
                aria-label="Find a person"
                placeholder="Find by name or email"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <div className="segments" role="radiogroup" aria-label="Show">
                {(
                  [
                    ["everyone", "Everyone"],
                    ["nofactor", "No second factor"],
                    ["locked", "Locked"],
                    ["off", "Switched off"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className={show === key ? "on" : undefined}>
                    <input type="radio" name={filterName} checked={show === key} onChange={() => setShow(key)} />
                    {label} <em>{counts[key]}</em>
                  </label>
                ))}
              </div>
              <HelpTip label="People">
                Each badge is one person: the band shows their role, 2FA whether they use a second factor, and the time
                when they were last active. An amber badge is locked after too many wrong passwords; a grey one is
                switched off and cannot sign in. Choose a badge to see more.
              </HelpTip>
            </div>

            {shown.length === 0 ? (
              <p className="people-empty">Nobody matches.</p>
            ) : (
              <ul className="people-grid" aria-label="People" data-assistant-part="people">
                {shown.map((person) => (
                  <li key={person.id}>
                    <PersonBadge
                      person={person}
                      teams={teams ? teamsOf(person.id, teams).map((team) => team.name) : null}
                      isYou={person.id === myId}
                      selected={person.id === selected}
                      now={now}
                      onSelect={() => open(person.id === selected ? null : person.id, tab)}
                    />
                  </li>
                ))}
              </ul>
            )}

            <p className="people-footnote">
              Veyra keeps at least one active Admin: the last one cannot lose the role or be switched off. People are
              switched off rather than deleted, so their history stays.
            </p>
          </div>

          {selected && (
            <>
              <div className="people-shade sheet-only" aria-hidden="true" onClick={() => open(null)} />
              <PersonPanel
                key={selected}
                id={selected}
                isYou={selected === myId}
                admin={admin}
                teams={teams}
                onTeamsChanged={() => {
                  void reloadTeams();
                  void load();
                }}
                tab={tab}
                onTab={(next) => open(selected, next)}
                onClose={() => open(null)}
                onChanged={() => void load()}
                now={now}
              />
            </>
          )}
        </div>
      )}

      {adding && (
        <AddUserPanel
          teams={teams ?? []}
          onClose={() => setAdding(false)}
          onAdded={(person) => {
            setAdding(false);
            void load();
            void reloadTeams();
            open(person.id);
          }}
        />
      )}
    </main>
  );
}

function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
