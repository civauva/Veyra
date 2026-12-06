import { useSearchParams } from "react-router";

import { api } from "../../api/client";
import type { AvailabilityView } from "../../api/types";
import { DataTable, type Lead, type TableColumn } from "../../ui/instruments";
import { formatAmount, formatSpan } from "../metricFormat";
import { useMetricData } from "../useMetricData";
import { databaseDetailHref, otherServerHref } from "./HashTarget";
import { PanelHead } from "./helpNames";

/** Props for {@link AvailabilitySection}. */
export interface AvailabilitySectionProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** Whether the Advanced view is on. */
  advanced: boolean;
}

/**
 * A SQL Server's availability on the Server tab (ADR 0020, area 12). The Simple view says whether it is healthy in one
 * line; the Advanced view lists replicas, each database's queue and lag, log shipping, and the cluster's nodes. Shows
 * nothing for a server without any of them. A replica leads to its own server's page and a database to its details on
 * the Storage area (ADR 0058, "Drilling in").
 */
export function AvailabilitySection({ engine, server, advanced }: AvailabilitySectionProps) {
  const { data } = useMetricData(`availability-${engine}-${server}`, (signal) =>
    api.databaseAvailability(engine, server, signal),
  );

  if (!data || (data.replicas.length === 0 && data.logShipping.length === 0 && data.nodes.length === 0)) {
    return null;
  }

  // The server says what is not well (VEY-68).
  const { trouble } = data;

  return (
    <section className="metric-panel" aria-labelledby="availability-head">
      <PanelHead
        id="availability-head"
        name="Availability"
        help={
          "Availability Groups, log shipping, and the failover cluster, read every minute " +
          "from the sys.dm_hadr views, msdb's log shipping monitor, and " +
          "sys.dm_os_cluster_nodes. Every replica should be healthy and every database " +
          "synchronizing. A growing queue or lag means a failover now would lose or delay " +
          "data."
        }
      >
        <span>Availability Groups, log shipping, and the cluster</span>
      </PanelHead>
      <p className={trouble.length > 0 ? "metrics-error" : "metrics-empty"}>
        {trouble.length > 0
          ? `Needs a look: ${trouble.join("; ")}.`
          : "Every replica, log-shipped database, and node is healthy."}
      </p>
      {advanced && <AvailabilityTables engine={engine} server={server} data={data} />}
    </section>
  );
}

/** One of a replica's, a database's, or a node's states, in a word, red when it is not well. */
function State({ well, words }: { well: boolean; words: string }) {
  return <span className={well ? "db-state" : "db-state bad"}>{words}</span>;
}

/** Props for {@link AvailabilityTables}. */
interface AvailabilityTablesProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The availability read. */
  data: AvailabilityView;
}

/** An Availability Group replica. */
type Replica = AvailabilityView["replicas"][number];
/** A database of an Availability Group on a replica. */
type GroupDatabase = AvailabilityView["databases"][number];
/** A log-shipped database. */
type Shipped = AvailabilityView["logShipping"][number];
/** A node of the failover cluster. */
type ClusterNode = AvailabilityView["nodes"][number];

/** The replicas, the groups' databases, log shipping, and the cluster's nodes, each a table where it has rows. */
function AvailabilityTables({ engine, server, data }: AvailabilityTablesProps) {
  const [params] = useSearchParams();
  const toDatabase = (database: string): Lead => ({
    href: databaseDetailHref(engine, server, database, params),
    says: "Click to see its files, log, and backups",
  });

  const replicaColumns: TableColumn<Replica>[] = [
    { key: "replica", title: "Replica", cell: (one) => one.replica },
    { key: "group", title: "Group", cell: (one) => one.group, priority: 2 },
    { key: "role", title: "Role", cell: (one) => one.role.toLowerCase() || "unknown role" },
    {
      key: "state",
      title: "State",
      cell: (one) => <State well={one.healthy} words={one.healthy ? "healthy" : "not healthy"} />,
    },
  ];
  const databaseColumns: TableColumn<GroupDatabase>[] = [
    { key: "database", title: "Database", cell: (one) => one.database },
    { key: "replica", title: "Replica", cell: (one) => one.replica, priority: 2 },
    { key: "queue", title: "Queue", cell: (one) => formatAmount(one.queueBytes), align: "end" },
    { key: "lag", title: "Lag", cell: (one) => formatSpan(one.lagSeconds), align: "end" },
    {
      key: "state",
      title: "State",
      cell: (one) => (
        <State well={one.synchronizing} words={one.synchronizing ? "synchronizing" : "not synchronizing"} />
      ),
    },
  ];
  const shippedColumns: TableColumn<Shipped>[] = [
    { key: "database", title: "Database", cell: (one) => one.database },
    { key: "side", title: "Side", cell: (one) => one.side },
    {
      key: "last",
      title: "Last backup or restore",
      cell: (one) => (one.delaySeconds === null ? "never" : `${formatSpan(one.delaySeconds)} ago`),
      priority: 2,
    },
    {
      key: "state",
      title: "State",
      cell: (one) => <State well={!one.behind} words={one.behind ? "behind" : "on time"} />,
    },
  ];
  const nodeColumns: TableColumn<ClusterNode>[] = [
    { key: "node", title: "Node", cell: (one) => one.node },
    { key: "state", title: "State", cell: (one) => one.state.toLowerCase() },
    { key: "owner", title: "Runs SQL Server", cell: (one) => (one.owner ? "yes" : "no") },
  ];

  return (
    <>
      {data.replicas.length > 0 && (
        <DataTable
          label="Replicas"
          columns={replicaColumns}
          rows={data.replicas}
          rowKey={(one) => `${one.group}-${one.replica}`}
          // The server open now leads nowhere; another replica is a server of its own.
          row={(one) =>
            one.replica === server
              ? null
              : { href: otherServerHref(engine, one.replica, params), says: "Click to open the server" }
          }
          sort={null}
        />
      )}
      {data.databases.length > 0 && (
        <DataTable
          label="Availability databases"
          columns={databaseColumns}
          rows={data.databases}
          rowKey={(one) => `${one.group}-${one.replica}-${one.database}`}
          row={(one) => toDatabase(one.database)}
          sort={null}
        />
      )}
      {data.logShipping.length > 0 && (
        <DataTable
          label="Log shipping"
          columns={shippedColumns}
          rows={data.logShipping}
          rowKey={(one) => `${one.database}-${one.side}`}
          row={(one) => toDatabase(one.database)}
          sort={null}
        />
      )}
      {data.nodes.length > 0 && (
        <DataTable
          label="Cluster nodes"
          columns={nodeColumns}
          rows={data.nodes}
          rowKey={(one) => one.node}
          // A node is a machine Veyra may not watch, so it stands for nothing more here.
          row={() => null}
          sort={null}
        />
      )}
    </>
  );
}
