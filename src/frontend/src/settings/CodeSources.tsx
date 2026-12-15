import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";

import { api } from "../api/client";
import type { CodeProvider, CodeSource, CodeSourceInput } from "../api/types";
import { useAdminOnly } from "../session/useAdminOnly";
import { HelpTip } from "../ui/HelpTip";
import { ShowInAdvanced, useViewMode } from "../ui/ViewToggle";

/** The providers, with their names and how each names a repository. */
const providers: Record<CodeProvider, { label: string; repository: string; server: string }> = {
  GitHub: { label: "GitHub", repository: "owner/repository", server: "https://github.example.com" },
  GitLab: { label: "GitLab", repository: "group/project", server: "https://gitlab.example.com" },
  AzureDevOps: {
    label: "Azure DevOps",
    repository: "organization/project/repository",
    server: "https://devops.example.com/tfs",
  },
  Bitbucket: {
    label: "Bitbucket",
    repository: "workspace/repository, or PROJECT/repository on a server",
    server: "https://bitbucket.example.com",
  },
};

/** The icon of a code source: angle brackets, as code is written. */
function CodeIcon() {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <path d="M8.5 7 3.5 12l5 5 M15.5 7l5 5-5 5 M13.5 4.5l-3 15" />
    </svg>
  );
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/**
 * Settings → Code sources (ADR 0034): the repository of each service, so a stack frame in the Logs inspector shows the
 * code around its line. Admins add, change, and remove them; a token goes in and never comes back. Anyone else who
 * opens Settings reads them (ADR 0047). Simple says in one line how many services show their code, with Add; Veyra
 * learns of no broken source until a frame is opened, so the list of sources, their configuration, is Advanced
 * (VEY-242).
 *
 * @returns The page's content, inside the Settings screen.
 */
export function CodeSources() {
  const [sources, setSources] = useState<CodeSource[] | null>(null);
  const [editing, setEditing] = useState<{ source: CodeSource | null } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { mayChange } = useAdminOnly();
  const [mode] = useViewMode();

  const load = useCallback(
    () =>
      api
        .codeSources()
        .then((listed) => {
          setSources(listed);
          setError(null);
        })
        .catch((failure: unknown) => setError(messageOf(failure))),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    try {
      await api.deleteCodeSource(id);
      setRemoving(null);
      await load();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  return (
    <div className="monitor" data-view={mode}>
      {sources && sources.length > 0 && (
        <p className="monitor-summary ok">
          {sources.length} {sources.length === 1 ? "service shows its" : "services show their"} code in stack traces
          {" · "}
          <ShowInAdvanced>Show them</ShowInAdvanced>
        </p>
      )}

      <div className="monitor-bar">
        <div className="monitor-kinds">
          <span className="monitor-kind on">
            Code sources <small>{sources?.length ?? "…"}</small>
          </span>
          <HelpTip label="Code sources">
            A code source tells Veyra where a service&apos;s code is kept. A stack frame of that service in the Logs
            inspector then shows the lines around it, read by the server at the commit the record names in
            vcs.ref.head.revision, or the branch otherwise. Everyone who can read the logs can read those lines.
          </HelpTip>
        </div>
        {mayChange && (
          <div className="monitor-adds">
            <button type="button" className="button primary" onClick={() => setEditing({ source: null })}>
              + Add code source
            </button>
          </div>
        )}
      </div>

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      {sources?.length === 0 && (
        <div className="monitor-card monitor-empty">
          <b>No code source yet</b>
          <p>
            Add the repository of a service, on GitHub, GitLab, Azure DevOps, or Bitbucket. Its stack traces in Logs
            then show the code around each frame, and how often the service failed there.
          </p>
        </div>
      )}

      {sources?.map((source) => (
        <article key={source.id} className="monitor-card monitor-server advanced-only" aria-label={source.service}>
          <span className="monitor-icon">
            <CodeIcon />
          </span>
          <div className="monitor-main">
            <b>{source.service}</b>
            <span className="monitor-meta">
              {providers[source.provider].label} · {source.repository} · {source.branch}
              {source.serverUrl && ` · ${source.serverUrl}`}
            </span>
            <span className="monitor-why">
              {source.tracePrefix ? `Traces start with ${source.tracePrefix}` : "Traces name paths in the repository"}
              {source.repositoryFolder && `, under ${source.repositoryFolder}`} ·{" "}
              {source.hasToken ? "Token kept" : "No token: a public repository"}
            </span>
          </div>
          {mayChange && (
            <div className="monitor-actions">
              <button type="button" className="button small quiet" onClick={() => setEditing({ source })}>
                Edit
              </button>
              {removing === source.id ? (
                <>
                  <button type="button" className="button small danger" onClick={() => void remove(source.id)}>
                    Remove {source.service}
                  </button>
                  <button type="button" className="button small quiet" onClick={() => setRemoving(null)}>
                    Keep
                  </button>
                </>
              ) : (
                <button type="button" className="button small quiet" onClick={() => setRemoving(source.id)}>
                  Remove
                </button>
              )}
            </div>
          )}
        </article>
      ))}

      {editing && (
        <CodeSourcePanel
          source={editing.source}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

/** Props for {@link CodeSourcePanel}. */
interface CodeSourcePanelProps {
  /** The code source to change, or null to add one. */
  source: CodeSource | null;
  /** Closes the panel. */
  onClose: () => void;
  /** Called after the save. */
  onSaved: () => void;
}

/**
 * The side panel that adds or changes a code source: the service and its repository, where its traces' paths start,
 * and the token. A stored token stays unless a new one is given or it is removed.
 */
function CodeSourcePanel({ source, onClose, onSaved }: CodeSourcePanelProps) {
  const titleId = useId();
  const first = useRef<HTMLInputElement>(null);
  const [service, setService] = useState(source?.service ?? "");
  const [provider, setProvider] = useState<CodeProvider>(source?.provider ?? "GitHub");
  const [serverUrl, setServerUrl] = useState(source?.serverUrl ?? "");
  const [repository, setRepository] = useState(source?.repository ?? "");
  const [branch, setBranch] = useState(source?.branch ?? "main");
  const [tracePrefix, setTracePrefix] = useState(source?.tracePrefix ?? "");
  const [repositoryFolder, setRepositoryFolder] = useState(source?.repositoryFolder ?? "");
  const [token, setToken] = useState("");
  const [removeToken, setRemoveToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function input(): CodeSourceInput {
    return {
      service: service.trim(),
      provider,
      serverUrl: serverUrl.trim() || null,
      repository: repository.trim(),
      branch: branch.trim(),
      tracePrefix: tracePrefix.trim(),
      repositoryFolder: repositoryFolder.trim(),
      // A new token replaces the stored one; none keeps it, unless it was removed.
      token: token || (removeToken ? "" : null),
    };
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      if (source) {
        await api.updateCodeSource(source.id, input());
      } else {
        await api.createCodeSource(input());
      }

      onSaved();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  const shape = providers[provider];

  return (
    <>
      <div className="monitor-shade" aria-hidden="true" onClick={onClose} />
      <aside className="monitor-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="monitor-panel-head">
          <h2 id={titleId}>{source ? `Change ${source.service}` : "Add a code source"}</h2>
          <button type="button" className="button small quiet" onClick={onClose}>
            Close
          </button>
        </header>

        <form className="monitor-panel-body" onSubmit={(event) => void save(event)}>
          <div className="monitor-panel-steps">
            <section className="monitor-step" aria-labelledby={`${titleId}-repository`}>
              <span className="monitor-step-number" aria-hidden="true">
                1
              </span>
              <div>
                <h3 id={`${titleId}-repository`}>The service and its repository</h3>
                <div className="monitor-fields">
                  <label className="monitor-field">
                    <span>Service</span>
                    <input
                      ref={first}
                      value={service}
                      required
                      maxLength={500}
                      placeholder="shop-api"
                      onChange={(event) => setService(event.target.value)}
                    />
                    <small>As it names itself in its telemetry</small>
                  </label>
                  <label className="monitor-field">
                    <span>Provider</span>
                    <select value={provider} onChange={(event) => setProvider(event.target.value as CodeProvider)}>
                      {(Object.keys(providers) as CodeProvider[]).map((option) => (
                        <option key={option} value={option}>
                          {providers[option].label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="monitor-fields">
                  <label className="monitor-field wide">
                    <span>Repository</span>
                    <input
                      value={repository}
                      required
                      maxLength={500}
                      placeholder={shape.repository}
                      onChange={(event) => setRepository(event.target.value)}
                    />
                    <small>Named {shape.repository}</small>
                  </label>
                  <label className="monitor-field">
                    <span>Branch</span>
                    <input
                      value={branch}
                      required
                      maxLength={200}
                      onChange={(event) => setBranch(event.target.value)}
                    />
                    <small>Read when a record names no commit</small>
                  </label>
                </div>
                <label className="monitor-field wide">
                  <span>Server</span>
                  <input
                    value={serverUrl}
                    type="url"
                    placeholder={shape.server}
                    onChange={(event) => setServerUrl(event.target.value)}
                  />
                  <small>Only for the provider&apos;s own server; empty for its cloud</small>
                </label>
              </div>
            </section>

            <section className="monitor-step" aria-labelledby={`${titleId}-paths`}>
              <span className="monitor-step-number" aria-hidden="true">
                2
              </span>
              <div>
                <h3 id={`${titleId}-paths`}>Where its traces&apos; paths start</h3>
                <p>
                  A trace names the file as the build machine had it, such as D:\Build\src\Settings.cs. Veyra strips the
                  prefix and reads the rest from the repository.
                </p>
                <div className="monitor-fields">
                  <label className="monitor-field wide">
                    <span>Path prefix in traces</span>
                    <input
                      value={tracePrefix}
                      maxLength={500}
                      placeholder="D:\Build\"
                      onChange={(event) => setTracePrefix(event.target.value)}
                    />
                  </label>
                  <label className="monitor-field">
                    <span>Folder in the repository</span>
                    <input
                      value={repositoryFolder}
                      maxLength={500}
                      placeholder="src/main/java"
                      onChange={(event) => setRepositoryFolder(event.target.value)}
                    />
                    <small>Where those paths start; often empty</small>
                  </label>
                </div>
              </div>
            </section>

            <section className="monitor-step" aria-labelledby={`${titleId}-token`}>
              <span className="monitor-step-number" aria-hidden="true">
                3
              </span>
              <div>
                <h3 id={`${titleId}-token`}>Access</h3>
                {source?.hasToken && !removeToken && (
                  <p>
                    The stored token stays unless you give a new one.{" "}
                    <button type="button" className="link-button" onClick={() => setRemoveToken(true)}>
                      Remove the token
                    </button>
                  </p>
                )}
                {removeToken && <p>The token is removed when you save.</p>}
                <label className="monitor-field wide">
                  <span>Token</span>
                  <input
                    type="password"
                    value={token}
                    autoComplete="off"
                    maxLength={500}
                    onChange={(event) => {
                      setToken(event.target.value);
                      setRemoveToken(false);
                    }}
                  />
                  <small>
                    Read-only access to this repository; none for a public one. Kept encrypted; never shown again.
                    Everyone who can read the logs can read the lines Veyra shows from it.
                  </small>
                </label>
              </div>
            </section>

            {error && (
              <p className="settings-error" role="alert">
                {error}
              </p>
            )}
          </div>

          <footer className="monitor-panel-foot">
            <button type="button" className="button quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button primary" disabled={busy}>
              Save
            </button>
          </footer>
        </form>
      </aside>
    </>
  );
}
