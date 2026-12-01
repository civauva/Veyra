import { useEffect, useId, useState } from "react";

import { api } from "../api/client";
import type { Team, TopologyCatalog } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { enforced } from "./accessCoverage";
import { AccessIcon } from "./AccessIcon";
import { blockIcon, blockLabel, blockParts } from "./accessWords";

/** Props for {@link TeamScope}. */
export interface TeamScopeProps {
  /** The team as edited. */
  draft: Team;
  /** The topology catalog, for the systems and how many blocks each holds. */
  catalog: TopologyCatalog;
  /** Whether only reading. */
  readOnly: boolean;
  /**
   * Sets the environments, or null for every one.
   *
   * @param environments - The environments.
   */
  onEnvironments(environments: string[] | null): void;
  /**
   * Sets the systems and blocks, or null for every one.
   *
   * @param blocks - The systems and blocks.
   */
  onBlocks(blocks: string[] | null): void;
}

/** One block the picker offers. */
interface Offer {
  /** The scope entry, `system:<id>` or `kind:environment:name`. */
  id: string;
  /** Its words. */
  label: string;
  /** What else to say about it, such as its environment. */
  hint: string;
}

/** The most environments whose blocks the picker reads, so a large estate does not ask too often. */
const mostEnvironments = 10;

/**
 * The team editor's scope (approved mockup 2): the environments the team sees, as chips turned on and off, and its
 * systems and blocks, as chips with a picker of the catalog's systems and the services, hosts, and databases seen in
 * the last day. "All" stands for every one, including those that appear later; new blocks in a chosen system join by
 * themselves (ADR 0047). The systems and blocks show while the server enforces them (`enforced.blocks`); otherwise
 * the card holds the environments alone.
 *
 * @param props - The team as edited, the catalog, whether only reading, and the changes.
 * @returns The card.
 */
export function TeamScope({ draft, catalog, readOnly, onEnvironments, onBlocks }: TeamScopeProps) {
  const titleId = useId();
  const [environments, setEnvironments] = useState<string[]>([]);
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [find, setFind] = useState("");
  const [finding, setFinding] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    api
      .homeEnvironments("", controller.signal)
      .then((choices) => setEnvironments(choices.environments.map((environment) => environment.name)))
      .catch(() => undefined);

    return () => controller.abort();
  }, []);

  // The services, hosts, and databases are read once the picker is first used, per environment, since a host's and a
  // database server's rows do not name one.
  useEffect(() => {
    if (!finding || offers !== null) {
      return undefined;
    }

    const controller = new AbortController();
    const to = new Date();
    const range = { from: new Date(to.getTime() - 86_400_000).toISOString(), to: to.toISOString() };
    const ask = (environment: string) => ({
      ...range,
      environment,
      filters: { limit: "200" },
      cursor: null,
    });

    void Promise.all(
      environments.slice(0, mostEnvironments).map(async (environment) => {
        const [services, hosts, databases] = await Promise.all([
          api.resourceServices(ask(environment), controller.signal).catch(() => null),
          api.resourceHosts(ask(environment), controller.signal).catch(() => null),
          api.resourceDatabases(ask(environment), controller.signal).catch(() => null),
        ]);

        return [
          ...(services?.items ?? []).map((row) => ({
            id: `service:${row.environment ?? environment}:${row.name}`,
            label: `${row.name} · service`,
            hint: row.environment ?? environment,
          })),
          ...(hosts?.items ?? []).map((row) => ({
            id: `${row.kind}:${environment}:${row.name}`,
            label: `${row.name} · ${row.kind}`,
            hint: environment,
          })),
          ...(databases?.items ?? []).map((row) => ({
            id: `database:${environment}:${row.server}`,
            label: `${row.server} · database`,
            hint: `${environment} · ${row.engine}`,
          })),
        ];
      }),
    ).then((lists) => {
      if (!controller.signal.aborted) {
        const seen = new Map(lists.flat().map((offer) => [offer.id, offer]));
        setOffers([...seen.values()]);
      }
    });

    return () => controller.abort();
  }, [finding, offers, environments]);

  const chosenEnvironments = draft.environments;
  const shownEnvironments = [...new Set([...environments, ...(chosenEnvironments ?? [])])];
  const blocks = draft.blocks;
  const countIn = (systemId: string) => catalog.nodes.filter((node) => node.system === systemId).length;
  const systemOffers: Offer[] = catalog.systems.map((system) => ({
    id: `system:${system.id}`,
    label: `${system.name} system`,
    hint: `${countIn(system.id)} blocks`,
  }));
  const needle = find.trim().toLowerCase();
  const matches = [...systemOffers, ...(offers ?? [])]
    .filter((offer) => !(blocks ?? []).includes(offer.id))
    .filter((offer) => !needle || `${offer.label} ${offer.hint}`.toLowerCase().includes(needle))
    .slice(0, 8);

  function toggleEnvironment(environment: string) {
    if (chosenEnvironments === null) {
      onEnvironments([environment]);
    } else if (chosenEnvironments.includes(environment)) {
      onEnvironments(chosenEnvironments.filter((one) => one !== environment));
    } else {
      onEnvironments([...chosenEnvironments, environment]);
    }
  }

  function add(id: string) {
    onBlocks([...(blocks ?? []), id]);
    setFind("");
  }

  // A typed entry in the server's own form is taken as it is; the server checks it.
  const typed = /^(service|database|external|host|container|agent|check):[^:]*:.+$/.test(find.trim())
    ? find.trim()
    : null;

  return (
    <section className="acc-card acc-scope-card advanced-only" aria-labelledby={titleId}>
      <header className="acc-card-head">
        <h2 id={titleId}>Scope</h2>
        <HelpTip label="Scope">
          {enforced.blocks
            ? 'Which data the team sees. What is outside the scope does not exist for its members: the server leaves it out of every list, chart, search, and export, and answers "not found" for it. All environments and All blocks include those that appear later.'
            : 'Which environments the team sees. Data from any other environment does not exist for its members: the server leaves it out of every list, chart, search, and export, and answers "not found" for it. All environments includes those that appear later.'}
        </HelpTip>
        <small className="acc-card-aside">which data the team sees</small>
      </header>

      <h3 className="acc-cap">Environments</h3>
      <div className="acc-env-chips" role="group" aria-label="Environments">
        <button
          type="button"
          className="acc-toggle"
          aria-pressed={chosenEnvironments === null}
          disabled={readOnly}
          onClick={() => onEnvironments(null)}
        >
          {chosenEnvironments === null && <AccessIcon name="check" size={14} />}
          All environments
        </button>
        {shownEnvironments.map((environment) => {
          const on = chosenEnvironments !== null && chosenEnvironments.includes(environment);

          return (
            <button
              key={environment}
              type="button"
              className="acc-toggle"
              aria-pressed={on}
              disabled={readOnly}
              onClick={() => toggleEnvironment(environment)}
            >
              <AccessIcon name={on ? "check" : "close"} size={14} />
              {environment}
            </button>
          );
        })}
        {!readOnly && <small className="acc-hint inline">click to turn on or off</small>}
      </div>

      {enforced.blocks && (
        <>
          <h3 className="acc-cap">Blocks</h3>
          <div className="acc-block-box">
            {blocks === null ? (
              <div className="acc-block-chips">
                <span className="acc-chip big">
                  <AccessIcon name="system" size={14} />
                  All blocks
                </span>
                {!readOnly && (
                  <button type="button" className="acc-link" onClick={() => onBlocks([])}>
                    Choose systems and blocks
                  </button>
                )}
              </div>
            ) : (
              <>
                <ul className="acc-block-chips" aria-label="Systems and blocks">
                  {blocks.map((block) => {
                    const parts = blockParts(block);
                    const label =
                      parts.kind === "system"
                        ? `${blockLabel(block, catalog.systems)} · ${countIn(parts.name)} blocks`
                        : blockLabel(block, catalog.systems);

                    return (
                      <li key={block} className="acc-chip big" title={block}>
                        <AccessIcon name={blockIcon(block)} size={14} />
                        {label}
                        {!readOnly && (
                          <button
                            type="button"
                            className="acc-icon-button"
                            aria-label={`Remove ${label}`}
                            onClick={() => onBlocks(blocks.filter((one) => one !== block))}
                          >
                            <AccessIcon name="close" size={12} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                  {blocks.length === 0 && <li className="acc-hint">No block yet: the team sees none.</li>}
                </ul>
                {!readOnly && (
                  <div className="acc-block-add">
                    <AccessIcon name="plus" size={15} />
                    <input
                      type="search"
                      aria-label="Add system, service, host or database"
                      placeholder="Add system, service, host or database"
                      value={find}
                      onFocus={() => setFinding(true)}
                      onChange={(event) => setFind(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          const pick = typed ?? matches[0]?.id;

                          if (pick) {
                            add(pick);
                          }
                        }
                      }}
                    />
                    <button type="button" className="acc-link" onClick={() => onBlocks(null)}>
                      All blocks
                    </button>
                  </div>
                )}
                {!readOnly && finding && (needle || matches.length > 0) && (
                  <ul className="acc-offers" aria-label="Blocks to add">
                    {typed && (
                      <li>
                        <button type="button" onClick={() => add(typed)}>
                          <AccessIcon name={blockIcon(typed)} size={14} />
                          <b>{typed}</b>
                          <small>as typed</small>
                        </button>
                      </li>
                    )}
                    {matches.map((offer) => (
                      <li key={offer.id}>
                        <button type="button" onClick={() => add(offer.id)}>
                          <AccessIcon name={blockIcon(offer.id)} size={14} />
                          <b>{offer.label}</b>
                          <small>{offer.hint}</small>
                        </button>
                      </li>
                    ))}
                    {offers === null && <li className="acc-hint">Looking for services, hosts, and databases…</li>}
                  </ul>
                )}
              </>
            )}
          </div>
          <p className="acc-hint">
            <AccessIcon name="info" size={14} /> New blocks in these systems join automatically.
          </p>
        </>
      )}
    </section>
  );
}
