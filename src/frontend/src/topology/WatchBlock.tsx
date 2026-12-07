import { useContext } from "react";
import { Link, useSearchParams } from "react-router";

import type { TopologyNode } from "../api/types";
import { exploreQuery } from "../explore/exploreAddress";
import { termText } from "../logs/queryText";
import { SessionContext } from "../session/SessionContext";
import { useMayEdit } from "../session/useMayEdit";
import { FollowButton } from "../things/FollowButton";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import "./watchBlock.css";

/** Props for {@link WatchBlock}. */
export interface WatchBlockProps {
  /** The selected block on the map or in the city. */
  node: TopologyNode;
}

/**
 * "Watch it" for a block selected on the map or in the city (ADR 0068): follow it, add an uptime check that watches it,
 * or alert on its logs, each only to whoever may, as the server also checks. A service, a host, or a database Veyra
 * knows can be followed; a service or a host checked; a service's logs alerted on, from Explore with its lines found,
 * where "Alert on this" makes the rule. A block outside, an agent, or a person not signed in gets nothing.
 *
 * @param props - The block.
 */
export function WatchBlock({ node }: WatchBlockProps) {
  const [params] = useSearchParams();
  const session = useContext(SessionContext);
  const mayCheck = useMayEdit("uptime");
  const mayAlert = useMayEdit("alerts");
  const signedIn = session?.state.status === "signedIn";
  const known = !node.declared && node.href !== null;
  const follows = signedIn && known && (node.kind === "service" || node.kind === "host" || node.kind === "database");
  const checks = mayCheck && known && (node.kind === "service" || node.kind === "host");
  const alerts = mayAlert && node.kind === "service";

  if (!follows && !checks && !alerts) {
    return null;
  }

  const lines = [termText("service", node.name), node.environment ? termText("environment", node.environment) : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <section className="watch-block" aria-label="Watch it">
      <h3>
        Watch it
        <HelpTip label="Watch it">
          Follow it to get email about its incidents, when My notifications on your account is on. An uptime check tests
          it from outside every minute and alerts when it stops answering. An alert on its logs opens its lines in
          Explore: narrow them to what matters, then choose Alert on this. Each shows only when you may set it.
        </HelpTip>
      </h3>
      <div className="watch-block-row">
        {follows && <FollowButton id={node.id} />}
        {checks && (
          <Link
            className="button small"
            to={carryTime(`/checks?${new URLSearchParams({ add: `${node.kind}:${node.name}` }).toString()}`, params)}
          >
            Add uptime check
          </Link>
        )}
        {alerts && (
          <Link className="button small" to={carryTime(exploreQuery("logs", lines), params)}>
            Alert on its logs
          </Link>
        )}
      </div>
    </section>
  );
}
