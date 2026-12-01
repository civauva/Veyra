import { useEffect, useId, useState } from "react";

import { api } from "../api/client";

/** What a check watches as the editor holds it: nothing, a service, or a host, with its name as typed. */
export interface WatchesChoice {
  /** `none` when the check watches neither. */
  kind: "none" | "service" | "host";
  /** The service's or host's name, as typed. */
  name: string;
}

/** Props for {@link WatchesField}. */
export interface WatchesFieldProps {
  /** Whether the check is a Windows service, which always watches its host. */
  windowsService: boolean;
  /** The host a Windows service runs on, as typed. */
  host: string;
  /** The choice. */
  value: WatchesChoice;
  /**
   * Called when the choice changes.
   *
   * @param next - The new choice.
   */
  onChange(next: WatchesChoice): void;
  /** The check's environment, whose services are suggested. */
  environment: string;
  /** Why the server refused the choice, or null. */
  error: string | null;
}

/** The choices, in the order offered. */
const choices: { kind: WatchesChoice["kind"]; label: string }[] = [
  { kind: "none", label: "Nothing" },
  { kind: "service", label: "A service" },
  { kind: "host", label: "A host" },
];

/**
 * What an uptime check watches (VEY-150): nothing, a service that sends telemetry, or a host. The check then shows on
 * that service's or host's page, and on the topology map a line joins them. A Windows service always watches the host
 * it runs on, so it only says so. Names are suggested from the services and hosts Veyra has seen, searched on the
 * server, but any name may be typed, as for one that has not sent anything yet.
 *
 * @param props - The kind of check, its host, the choice, its environment, and the server's reason.
 * @returns The field.
 */
export function WatchesField({ windowsService, host, value, onChange, environment, error }: WatchesFieldProps) {
  const id = useId();
  const suggestions = useSuggestions(windowsService ? "none" : value.kind, value.name, environment);
  const errorId = `${id}-error`;

  return (
    <fieldset className="up-watches" aria-describedby={error ? errorId : `${id}-help`}>
      <legend>Watches</legend>
      {windowsService ? (
        <p className="up-watches-fixed">
          Its host, <strong>{host.trim() || "the host above"}</strong>
        </p>
      ) : (
        <>
          <div className="up-kinds">
            {choices.map((one) => (
              <label key={one.kind} className={value.kind === one.kind ? "on" : ""}>
                <input
                  type="radio"
                  name={`${id}-watches`}
                  value={one.kind}
                  checked={value.kind === one.kind}
                  onChange={() => onChange({ ...value, kind: one.kind })}
                />
                {one.label}
              </label>
            ))}
          </div>
          {value.kind !== "none" && (
            <div className="up-field">
              <label htmlFor={`${id}-name`}>{value.kind === "service" ? "Service name" : "Host name"}</label>
              <input
                id={`${id}-name`}
                className="up-mono"
                value={value.name}
                required
                list={`${id}-list`}
                placeholder={value.kind === "service" ? "shop-web" : "web-01"}
                onChange={(event) => onChange({ ...value, name: event.target.value })}
              />
              <datalist id={`${id}-list`}>
                {suggestions.map((one) => (
                  <option key={one} value={one} />
                ))}
              </datalist>
            </div>
          )}
        </>
      )}
      {error ? (
        <small className="up-field-error" id={errorId}>
          {error}
        </small>
      ) : (
        <small id={`${id}-help`}>
          {windowsService
            ? "A Windows service shows on its host's page."
            : "The check shows on that service's or host's page, and the map joins them with a line."}
        </small>
      )}
    </fieldset>
  );
}

/**
 * The names of the services or hosts that hold the typed text, searched on the server once typing pauses for 300 ms.
 * Nothing is suggested when the person cannot read the lists; a name can still be typed.
 *
 * @param kind - What is watched; nothing is asked for `none`.
 * @param text - The name as typed.
 * @param environment - The check's environment.
 * @returns At most a page of names.
 */
function useSuggestions(kind: WatchesChoice["kind"], text: string, environment: string): string[] {
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    if (kind === "none") {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const to = new Date();
      const query = {
        from: new Date(to.getTime() - 7 * 86_400_000).toISOString(),
        to: to.toISOString(),
        environment: environment.trim() || null,
        filters: { search: text.trim(), sort: "name" },
        cursor: null,
      };
      const read =
        kind === "service"
          ? Promise.resolve()
              .then(() => api.resourceServices(query, controller.signal))
              .then((page) => page.items.map((item) => item.name))
          : Promise.resolve()
              .then(() => api.resourceHosts(query, controller.signal))
              .then((page) => page.items.map((item) => item.name));

      read.then(setNames).catch(() => setNames([]));
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [kind, text, environment]);

  return kind === "none" ? [] : names;
}
