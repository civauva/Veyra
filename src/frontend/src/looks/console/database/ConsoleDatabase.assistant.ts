import type { AlertListItem, ServerOverview } from "../../../api/types";
import { alertTitle } from "../../../alerts/ruleWords";
import { judge, type ReadingEntry, type FigureReading, type Limits, type Tone } from "../../../assistant/entry";

/** What the SQL Server screen holds, which its Assistant entry reads (ADR 0070). */
export interface SqlServerPage {
  /** The server's name. */
  server: string;
  /** The overview read. */
  overview: ServerOverview;
  /** The server's open alerts; null while they are read. */
  alerts: AlertListItem[] | null;
}

/** Where the guides are, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/sqlserver.md";

/** A share in whole percent, such as "34%". */
function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

/** A time in the largest whole unit that reads well: "40 min", "26 h", "3 days". */
function age(seconds: number): string {
  if (seconds < 3600) {
    return `${Math.max(1, Math.round(seconds / 60))} min`;
  }

  if (seconds < 3 * 86_400) {
    return `${Math.round(seconds / 3600)} h`;
  }

  return `${Math.round(seconds / 86_400)} days`;
}

/** The order of tones, worst last. */
const toneOrder: Tone[] = ["none", "ok", "warn", "bad"];

/** The worse of two tones. */
function worse(a: Tone, b: Tone): Tone {
  return toneOrder.indexOf(a) >= toneOrder.indexOf(b) ? a : b;
}

/**
 * Reads the four Simple figures and the Advanced ones against the limits in force. Pure.
 *
 * @param overview - The overview read.
 * @param limits - The limits of the rules that watch the server.
 * @returns Each figure's reading.
 */
function readFigures(overview: ServerOverview, limits: Limits): Record<string, FigureReading> {
  const { figures, machine, storage } = overview;
  const read: Record<string, FigureReading> = {};

  const cpu = figures.cpu.value;
  const cpuLimit = limits.of("db-cpu");

  if (cpu !== null) {
    const tone = judge(cpu, cpuLimit);

    read.cpu = {
      value: percent(cpu),
      tone,
      says: !cpuLimit
        ? "SQL Server's share of the machine's CPU."
        : tone === "ok"
          ? `Plenty of room. Veyra warns from ${percent(cpuLimit.warning ?? 1)}.`
          : `Busy: Veyra warns from ${percent(cpuLimit.warning ?? 1)} and calls it critical from ${percent(cpuLimit.critical ?? 1)}.`,
    };
  }

  if (figures.sqlMemory.value !== null) {
    read.memory = {
      value: machine.memoryBytes ? percent(figures.sqlMemory.value / machine.memoryBytes) : "—",
      tone: "ok",
      says: "Normal even when high: SQL Server keeps memory for its cache on purpose. A falling page life says it is short.",
    };
  }

  if (figures.sessions.value !== null) {
    read.sessions = {
      value: Math.round(figures.sessions.value).toLocaleString("en"),
      tone: "none",
      says: "User connections now. Many more than usual points at a pool that does not close its connections.",
    };
  }

  const blocked = figures.blocked.value;
  const blockingLimit = limits.of("db-blocking");

  if (blocked !== null) {
    const count = Math.round(blocked);

    read.blocked = {
      value: String(count),
      tone: count === 0 ? "ok" : judge(count, blockingLimit) === "ok" ? "warn" : judge(count, blockingLimit),
      says:
        count === 0
          ? "Nothing waits on another session's lock."
          : `${count === 1 ? "One session waits" : `${count} sessions wait`} on another's lock. Blocking shows who holds it.`,
    };
  }

  if (figures.size.value !== null) {
    read.size = {
      value: formatSize(figures.size.value),
      tone: "none",
      says:
        storage.growth24hBytes === null
          ? "Data and log files of every database together."
          : `Data and log files together; ${formatSize(Math.abs(storage.growth24hBytes))} ${storage.growth24hBytes < 0 ? "smaller" : "larger"} than a day ago.`,
    };
  }

  const backup = figures.lastFullBackupSeconds.value;
  const backupLimit = limits.of("db-backup-age");

  if (backup !== null) {
    const tone = judge(backup, backupLimit);

    read["full-backup"] = {
      value: age(backup),
      tone,
      says: limits.silenced("db-backup-age")
        ? "The oldest database's last full backup. Its rule is ignored here, so nothing alerts on it."
        : !backupLimit
          ? "How long ago the database with the oldest full backup had its last one."
          : tone === "ok"
            ? `Recent enough: Veyra warns after ${age(backupLimit.warning ?? 0)}.`
            : `Past the ${age(backupLimit.warning ?? 0)} limit: a failed disk now would lose everything since then.`,
    };
  }

  if (figures.batchRequests.value !== null) {
    read.batches = {
      value: `${Math.round(figures.batchRequests.value).toLocaleString("en")}/s`,
      tone: "none",
      says: "How busy the server is: statement batches each second, against the period before.",
    };
  }

  const free = figures.volumeFree.value;
  const volumeLimit = limits.of("db-volume-space");

  if (free !== null) {
    // The rule judges the share in use; the page shows the share free.
    const tone = judge(1 - free, volumeLimit);
    const warnFree = volumeLimit?.warning === null || volumeLimit === undefined ? null : 1 - volumeLimit.warning;

    read.volume = {
      value: percent(free),
      tone,
      says:
        warnFree === null
          ? "The free share of the fullest volume that holds database files."
          : tone === "ok"
            ? `Room to spare: Veyra warns below ${percent(warnFree)} free.`
            : `Filling: Veyra warns below ${percent(warnFree)} free. Storage shows what grows.`,
    };
  }

  return read;
}

/** Bytes in the largest unit that reads well. */
function formatSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** The alert's title, as the alert list words it. */
function titleOf(alert: AlertListItem): string {
  return alertTitle(alert.rule, alert.block, alert.value, false);
}

/**
 * The Assistant's entry for a SQL Server (ADR 0070): is it coping, and is its data safe. The verdict names the worst
 * open alert first, then the worst figure; the figures are read against the rules' limits.
 */
export const sqlServerAssistant: ReadingEntry<SqlServerPage> = {
  route: "database",
  name: "SQL Server",
  purpose: "How one database server copes, and whether its data is safe, area by area.",
  question: ({ server }) => `Is ${server} coping, and is its data safe?`,
  about: ({ overview }) => {
    const { machine } = overview;
    const product = ["SQL Server", machine.version, machine.edition].filter(Boolean).join(" ");
    const databases = machine.databases === 1 ? "1 database" : `${machine.databases} databases`;

    return `${product}, holding ${databases}${machine.osName ? `, on ${machine.osName}` : ""}.`;
  },
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state, and what needs you",
      says:
        "The pill says how the server is; the line under its name says what needs you, if anything. A display name " +
        "an Admin gave it heads the page, with its name in telemetry under it; Admins edit both from Edit (key E). " +
        "When the server stops reporting, a band under it says since when, and leads to why.",
    },
    {
      id: "areas",
      icon: "list",
      title: "Its areas",
      says:
        "Each area of the server, lit by its own alerts. Open one to see its details. Jobs, Events, and Server are " +
        "in Advanced. Live shows what runs now; Watch now there has the agent read it every 5 seconds for 10 " +
        "minutes, then go back by itself.",
    },
    {
      id: "needs",
      icon: "alert",
      title: "What needs you",
      says:
        "The server's open alerts, the worst first, each leading to what it means and how to fix it. Nothing is " +
        "drawn when none is open.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Health figures",
      says: "The figures that say whether the server copes, each against the period before.",
    },
    {
      id: "performance",
      icon: "chart",
      title: "Performance over the range",
      says: "CPU, memory, and waits in one chart, said in short above it in Advanced: CPU and memory in percent, waits on their own scale at the right. The alerts and server events of the range are dots in one lane above the chart, bigger for more and red when one is critical. Click an hour or a dot to see how that hour went; drag across the chart, press + and −, or use Ctrl with the wheel to zoom, kept in the address. The panel opens the window's sessions, statements, waits, blocking, and events.",
    },
  ],
  figures: [
    { id: "cpu", part: "figures", label: "Instance CPU" },
    { id: "memory", part: "figures", label: "SQL memory", advanced: true },
    { id: "sessions", part: "figures", label: "Active sessions", advanced: true },
    { id: "blocked", part: "figures", label: "Blocked sessions" },
    { id: "size", part: "figures", label: "Database size", advanced: true },
    { id: "full-backup", part: "figures", label: "Last full backup" },
    { id: "batches", part: "figures", label: "Batch requests", advanced: true },
    { id: "volume", part: "figures", label: "Volume free" },
  ],
  read: ({ server, overview, alerts }, limits) => {
    const figures = readFigures(overview, limits);
    const open = [...(alerts ?? [])].sort(
      (a, b) => (b.severity === "Critical" ? 1 : 0) - (a.severity === "Critical" ? 1 : 0),
    );
    const worst = open[0];
    const critical = open.filter((alert) => alert.severity === "Critical").length;
    const warnings = open.filter((alert) => alert.severity === "Warning").length;
    const figureTone = Object.values(figures).reduce<Tone>((tone, figure) => worse(tone, figure.tone), "none");
    const shownTones = ["cpu", "blocked", "full-backup", "volume"]
      .map((id) => figures[id])
      .filter((figure): figure is FigureReading => figure !== undefined);
    const worstFigure = shownTones.find((figure) => figure.tone === "bad") ?? shownTones.find((f) => f.tone === "warn");

    // A server that stopped reporting comes first: every figure on the page is as old as its last read (VEY-249).
    const silent = open.find((alert) => alert.rule === "not-reporting");
    const verdict = silent
      ? {
          headline: "Not reporting.",
          text: `${titleOf(silent)}: the figures here are the last that arrived. Its alert says why, and how to fix it.`,
          tone: "bad" as const,
        }
      : critical > 0 && worst
        ? { headline: "Needs you now.", text: `${titleOf(worst)}.`, tone: "bad" as const }
        : warnings > 0 && worst
          ? {
              headline: warnings === 1 ? "Coping, one risk." : `Coping, ${warnings} risks.`,
              text: `The worst: ${titleOf(worst)}.`,
              tone: "warn" as const,
            }
          : worstFigure
            ? {
                headline: figureTone === "bad" ? "Close to a limit." : "Coping, one figure to watch.",
                text: worstFigure.says,
                tone: worstFigure.tone,
              }
            : {
                headline: "Coping well.",
                text: `CPU ${figures.cpu?.value ?? "—"}, nothing blocked, backups recent, and room on disk. Nothing needs you.`,
                tone: "ok" as const,
              };

    const simple = shownTones.map((figure, index) => `${figure.value}${index < shownTones.length - 1 ? "," : ""}`);

    return {
      verdict,
      start: open.length > 0 ? "needs" : undefined,
      parts: {
        state:
          open.length === 0
            ? `${server} has no open alert, so the pill says OK and the line has nothing to ask of you.`
            : `${open.length === 1 ? "One open alert" : `${open.length} open alerts`}: ${titleOf(open[0] as AlertListItem)}. The line under the name leads to it.`,
        needs:
          open.length === 0
            ? "Nothing needs you, so the list is not drawn."
            : `${open.length === 1 ? "One alert needs" : `${open.length} alerts need`} you, the worst first: ${titleOf(open[0] as AlertListItem)}. Each opens what it means and how to fix it.`,
        figures:
          shownTones.length === 0
            ? "The figures arrive with the agent's next read, every minute."
            : `Now ${simple.join(" ")}. ${worstFigure ? worstFigure.says : "All within their limits."}`,
      },
      figures,
    };
  },
  more: {
    flow: ["SQL Server", "Veyra agent, every minute"],
    terms: [
      {
        term: "Blocked session",
        meaning: "A session waiting for a lock another session holds. A short wait is normal; a long one stalls users.",
      },
      {
        term: "Not reporting",
        meaning:
          "No figures arrived for 5 minutes. The server, the way to it, or the agent that reads it stopped; its alert " +
          "says which, and its other alerts stay open until it reports again.",
      },
      {
        term: "Error watch",
        meaning:
          "A small session the login script adds, veyra_errors, that keeps errors 825 and 833 about failing disks for " +
          "the agent to read. Coverage in Advanced says whether it is set up.",
      },
      {
        term: "Full backup",
        meaning:
          "A copy of a whole database. Without a recent one, a failed disk loses everything since the last copy.",
      },
    ],
    guide,
  },
};
