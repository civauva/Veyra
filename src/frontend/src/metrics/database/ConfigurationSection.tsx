import { api } from "../../api/client";
import type { ConfigurationView } from "../../api/types";
import { DataTable, type TableColumn } from "../../ui/instruments";
import { unreadText } from "./unread";
import { formatClockTime } from "../metricFormat";
import { useMetricData } from "../useMetricData";
import { PanelHead } from "./helpNames";
import { FindingItem } from "./StorageTab";

/** Props for {@link ConfigurationSection}. */
export interface ConfigurationSectionProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** Whether the Advanced view is on. */
  advanced: boolean;
  /** Whether the login lacks a permission this tab needs, so an empty answer proves nothing (VEY-58). */
  blind?: boolean;
}

/** One server setting with its recommended value. */
type Setting = ConfigurationView["settings"][number];

/** The settings' columns; a setting off its recommendation is a finding above, so its row leads nowhere. */
const settingColumns: TableColumn<Setting>[] = [
  { key: "setting", title: "Setting", cell: (setting) => setting.name },
  { key: "value", title: "Value", cell: (setting) => setting.value || "–" },
  { key: "recommended", title: "Recommended", cell: (setting) => setting.recommended },
];

/**
 * A SQL Server's configuration and security posture on the Server tab (ADR 0020, area 13): what to change, with the
 * statement to run; the Advanced view adds every setting worth knowing, the sysadmin members, and the changes of the
 * last 30 days.
 */
export function ConfigurationSection({ engine, server, advanced, blind = false }: ConfigurationSectionProps) {
  const { data } = useMetricData(`configuration-${engine}-${server}`, (signal) =>
    api.databaseConfiguration(engine, server, signal),
  );

  if (!data || (data.settings.every((setting) => setting.value === "") && data.findings.length === 0)) {
    return null;
  }

  return (
    <section className="metric-panel" aria-labelledby="configuration-head">
      <PanelHead
        id="configuration-head"
        name="Configuration and security"
        help={
          "Server settings against their recommended values, such as max server memory, max " +
          "degree of parallelism, and cost threshold for parallelism, and the security " +
          "posture: sa enabled, sysadmin members, xp_cmdshell, TRUSTWORTHY databases. Read " +
          "every hour from sys.configurations and the security catalog views; each finding " +
          "has the statement that fixes it."
        }
      >
        <span>read every hour</span>
      </PanelHead>
      {data.findings.length === 0 ? (
        <p className="metrics-empty">{blind ? unreadText : "The settings and security posture look right."}</p>
      ) : (
        <ul className="live-findings">
          {data.findings.map((finding, index) => (
            <FindingItem key={`${finding.kind}-${index}`} finding={finding} />
          ))}
        </ul>
      )}
      {advanced && (
        <>
          <DataTable
            label="Settings"
            columns={settingColumns}
            rows={data.settings}
            rowKey={(setting) => setting.name}
            row={() => null}
            sort={null}
          />
          <p className="metrics-empty">sysadmin: {data.sysadmins.join(", ") || "–"}</p>
          {data.changes.length > 0 && (
            <ul className="live-plain">
              {data.changes.map((change) => (
                <li key={`${change.at}-${change.item}-${change.to}`}>
                  <span>
                    <b>{formatClockTime(change.at)}</b>{" "}
                    {change.item === "sysadmin"
                      ? `${change.to} joined sysadmin`
                      : `${change.item}: ${change.from} → ${change.to}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
