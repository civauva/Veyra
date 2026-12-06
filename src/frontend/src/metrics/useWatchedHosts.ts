import { useEffect, useState } from "react";

import { api } from "../api/client";

/**
 * Which of the hosts a route called Veyra watches, so a host's mark opens its page and any other host its requests
 * (ADR 0058, "Drilling in"). Each name is looked up once in the inventory, by search; until the answers arrive, and for a
 * name the inventory does not hold, the host counts as outside.
 *
 * @param names - The hosts called, as their calls name them.
 * @returns The names Veyra watches.
 */
export function useWatchedHosts(names: string[]): ReadonlySet<string> {
  const wanted = [...new Set(names.filter(Boolean))].sort();
  const key = wanted.join("\n");
  const [watched, setWatched] = useState<{ key: string; names: ReadonlySet<string> }>({ key: "", names: new Set() });

  useEffect(() => {
    if (!key) {
      return;
    }

    const abort = new AbortController();
    const asked = key.split("\n");

    void Promise.all(
      asked.map((name) =>
        api
          .thingList(
            { from: "", to: "", environment: null, filters: { kind: "host", search: name }, cursor: null },
            abort.signal,
          )
          .then((page) => (page.items.some((item) => item.kind === "host" && item.name === name) ? name : null))
          // A host that cannot be looked up counts as outside: its mark still finds its requests.
          .catch(() => null),
      ),
    ).then((found) => {
      if (!abort.signal.aborted) {
        setWatched({ key, names: new Set(found.filter((name): name is string => name !== null)) });
      }
    });

    return () => abort.abort();
  }, [key]);

  return watched.key === key ? watched.names : new Set();
}
