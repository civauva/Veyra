import { alertTitle } from "../alerts/ruleWords";
import type { HomeAlert, Overview, OverviewFigures, OverviewTileId } from "../api/types";
import type { FigureReading, FullReading, PageReading, ReadingEntry, Tone } from "../assistant/entry";
import { formatRatio } from "../home/homeFormat";
import { changeTone, changeWords, shortCount } from "../resources/resourceFormat";
import { readThingId } from "../things/thingId";
import { availabilityWords } from "./OverviewTiles";

/** What the Overview holds, which its Assistant entry reads (ADR 0070). */
export interface OverviewPage {
  /** The environment shown, or null for every one. */
  environment: string | null;
  /** The board's read. */
  overview: Overview;
  /** The open alerts, as the shell counts them. */
  alerts: HomeAlert[];
  /** The tiles on the person's board, those their teams do not open already left out (ADR 0047). */
  tiles: OverviewTileId[];
  /** The tiles the person may have on their board: those their teams open, and Advanced ones only when not kept to Simple. */
  allowed: OverviewTileId[];
  /** Whether the person may arrange their board: Advanced is open to them. */
  mayCustomize: boolean;
}

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/navigation.md#the-overviews-lines";

/**
 * What a part says when its tile is not on the board: that the person may add it back, or, when their teams do not
 * open it, whom to ask. Customize is named only to a person who may use it.
 *
 * @param tile - The tile.
 * @param page - The page, for what the person may have and do.
 * @returns The sentence.
 */
function notOnBoard(tile: OverviewTileId, { allowed, mayCustomize }: OverviewPage): string {
  if (!allowed.includes(tile)) {
    return "Not on your board: your teams do not open it. Ask an Admin if you need it.";
  }

  return mayCustomize ? "Not on your board. In Advanced, Customize adds it." : "Not on your board.";
}

/** The name of the thing a figure opens, or null. */
function nameOf(thing: string | null): string | null {
  return thing ? (readThingId(thing)?.name ?? null) : null;
}

/** "1 host", "3 hosts". */
function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** The alert's title, as Needs attention words it. */
function titleOf(alert: HomeAlert): string {
  return alertTitle(alert.rule, alert, alert.value, false);
}

/**
 * Reads the board's figures. Pure. The Overview is about no single thing, so there are no limits to read against: each
 * figure's tone is the one the tile itself shows.
 *
 * @param figures - The figures read.
 * @returns Each figure's reading.
 */
function readFigures(figures: OverviewFigures): Record<string, FigureReading> {
  const { services, hosts, databases, requests, errorRatio, openAlerts, jobs, availability } = figures;
  const read: Record<string, FigureReading> = {};
  const worstService = nameOf(services.thing);

  read.services = {
    value: `${services.healthy} of ${services.total}`,
    tone: services.critical > 0 ? "bad" : services.warning > 0 ? "warn" : services.total > 0 ? "ok" : "none",
    says:
      services.total === 0
        ? "No service sends telemetry yet."
        : services.critical > 0
          ? `${count(services.critical, "service")} with a critical alert${worstService ? `, the worst ${worstService}` : ""}. The figure opens it.`
          : services.warning > 0
            ? `${count(services.warning, "service")} with a warning${worstService ? `, the worst ${worstService}` : ""}.`
            : services.silent > 0
              ? `Healthy, but ${services.silent} sent nothing lately: stopped, or no longer sending.`
              : "Every service is healthy.",
  };

  const silentHosts = Math.max(0, hosts.known - hosts.online);
  const silentHost = nameOf(hosts.thing);

  read.hosts = {
    value: `${hosts.online} of ${hosts.known}`,
    tone: silentHosts > 0 ? "warn" : hosts.known > 0 ? "ok" : "none",
    says:
      hosts.known === 0
        ? "No host reports its metrics yet."
        : silentHosts > 0
          ? `${silentHosts === 1 ? "One host is" : `${silentHosts} hosts are`} silent${silentHost ? `, such as ${silentHost}` : ""}: the machine or its agent stopped reporting.`
          : "Every host reported lately.",
  };

  read.databases = {
    value: String(databases.servers),
    tone: "none",
    says: `${count(databases.databases, "database")} on ${count(databases.servers, "server")}, the system ones left out.`,
  };

  if (requests.count !== null) {
    read.requests = {
      value: shortCount(requests.count),
      tone: "none",
      says: `HTTP requests the services answered in the range, ${changeWords(requests.change)}.`,
    };
  }

  if (errorRatio.value !== null) {
    const rising = changeTone(errorRatio.change, true) === "bad";
    const worst = nameOf(errorRatio.thing);

    read.errors = {
      value: formatRatio(errorRatio.value),
      tone: rising ? "bad" : "ok",
      says: rising
        ? `Rising, ${changeWords(errorRatio.change, true)}.${worst ? ` ${worst} has the most errors; the figure opens it.` : ""}`
        : errorRatio.value === 0
          ? "No request failed with a server error."
          : "Requests that failed with a server error (5xx), no more than before.",
    };
  }

  const alertsOpen = openAlerts.critical + openAlerts.warning;

  read.alerts = {
    value: String(alertsOpen),
    tone: openAlerts.critical > 0 ? "bad" : openAlerts.warning > 0 ? "warn" : "ok",
    says:
      openAlerts.critical > 0
        ? `${openAlerts.critical} critical: act now. Needs attention lists them, worst first.`
        : openAlerts.warning > 0
          ? `${count(openAlerts.warning, "warning")}: care within a day. Needs attention lists them.`
          : "No critical or warning alert is open. Advice is not counted: it is never urgent.",
  };

  read.jobs = {
    value: formatRatio(jobs.succeededRatio),
    tone: jobs.failed > 0 ? "warn" : jobs.runs > 0 ? "ok" : "none",
    says:
      jobs.runs === 0
        ? "No job ran in the range."
        : jobs.failed > 0
          ? `${jobs.failed} of ${jobs.runs} runs failed. The figure opens the latest failed job.`
          : `All ${jobs.runs} runs succeeded.`,
  };

  read.availability = {
    value: availabilityWords(availability.ratio),
    tone: "none",
    says: `The share of the last ${availability.days} days without a critical alert on any service. It counts alerts; it is not an uptime check.`,
  };

  return read;
}

/**
 * Reads Simple's one list (ADR 0082): how many things need you and the worst, and how many more are fine.
 *
 * @param needs - What needs you, or null when the board does not have the list: the Advanced board, or before it is
 * read.
 * @returns The part's sentence.
 */
function readNeedsYou(needs: Overview["needsYou"]): string {
  if (!needs) {
    return "Simple's board lists what needs you; Advanced lists every thing of each kind in its own table.";
  }

  const { services, databases, hosts, containers, jobs, checks } = needs.fine;
  const fine = [services, databases, hosts, containers, jobs, checks].reduce<number>((sum, n) => sum + (n ?? 0), 0);
  const worst = needs.items[0];

  if (needs.total === 0 || !worst) {
    return `Nothing needs you: all ${fine} are fine.`;
  }

  return `${needs.total === 1 ? "1 thing needs" : `${needs.total} things need`} you, the worst ${worst.label}: a row opens it, what is wrong opens how to fix it. ${fine} more ${fine === 1 ? "is" : "are"} fine.`;
}

/**
 * The Assistant's entry for the Overview (ADR 0070): is everything working, and what needs you. The verdict names the
 * worst open alert first, then the worst of the Simple figures. A part whose tile is not on the person's board says
 * so instead of describing it.
 */
export const overviewAssistant: ReadingEntry<OverviewPage> = {
  route: "home",
  name: "Overview",
  purpose: "Whether everything you watch is working, and what needs you first.",
  question: ({ environment }) =>
    environment
      ? `Is everything in ${environment} working, and what needs you?`
      : "Is everything working, and what needs you?",
  about: ({ overview }) => {
    const figures = overview.figures;

    return figures
      ? `${count(figures.services.total, "service")}, ${count(figures.hosts.known, "host")}, and ${count(figures.databases.servers, "database server")} you may see, the worst first.`
      : "Every service, host, container, and database you may see, the worst first.";
  },
  parts: [
    {
      id: "state",
      icon: "state",
      title: "The verdict",
      says: "The ring holds every thing watched, a segment each, worst first. The sentence says whether anything needs you; the line under it whether you can trust that: how many things report and how fresh the data is. In Advanced, Since you looked pins what changed since your last visit.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Health figures",
      says: "The figures that say whether things are healthy, each against the period before. Each opens what it counts.",
    },
    {
      id: "needs",
      icon: "alert",
      title: "What needs you",
      says: "At most two cards, one per incident, worst first: how long it has lasted, what it means, its figures or its chart, who is on it, and the next step. The rest is one row that opens All alerts.",
    },
    {
      id: "needsYou",
      icon: "list",
      title: "The list of what needs you",
      says: "In Simple, the board is one list: every service, host, container, database server, job, and check that is critical, warning, or silent, worst first. A row opens the thing; what is wrong opens the part of its page that says how to fix it. The line under it counts the things that are fine and opens their lists. Advanced lists every thing of each kind in its own table instead.",
    },
    {
      id: "coming",
      icon: "chart",
      title: "Coming up",
      says: "Below everything: a disk full within two weeks at its pace, a certificate expiring within three weeks.",
    },
    {
      id: "activity",
      icon: "chart",
      title: "Request activity",
      says: "Requests and server errors across services over the range. A moment opens its traces.",
    },
  ],
  figures: [
    { id: "services", part: "figures", label: "Services" },
    { id: "hosts", part: "figures", label: "Hosts" },
    { id: "databases", part: "figures", label: "Database instances", advanced: true },
    { id: "requests", part: "figures", label: "Request volume", advanced: true },
    { id: "errors", part: "figures", label: "Error rate" },
    { id: "alerts", part: "figures", label: "Open alerts" },
    { id: "jobs", part: "figures", label: "Jobs succeeded", advanced: true },
    { id: "availability", part: "figures", label: "Availability", advanced: true },
  ],
  read: (page): FullReading => {
    const { overview, alerts, tiles } = page;
    const onBoard = new Set(tiles);
    const figures = overview.figures && onBoard.has("figures") ? readFigures(overview.figures) : {};
    // Advice is a recommendation, never urgent: the verdict and the pill's words leave it to the Advice list.
    const critical = alerts.filter((alert) => alert.severity === "Critical");
    const warnings = alerts.filter((alert) => alert.severity === "Warning");
    const worstAlert = critical[0] ?? warnings[0];
    const simple = ["services", "hosts", "errors"]
      .map((id) => figures[id])
      .filter((figure): figure is FigureReading => figure !== undefined);
    const worstFigure =
      simple.find((figure) => figure.tone === "bad") ?? simple.find((figure) => figure.tone === "warn");

    const verdict: PageReading["verdict"] =
      critical.length > 0 && worstAlert
        ? {
            headline: "Needs you now.",
            text: `${titleOf(worstAlert)}.${critical.length > 1 ? ` ${critical.length - 1} more critical.` : ""}`,
            tone: "bad",
          }
        : warnings.length > 0 && worstAlert
          ? {
              headline: warnings.length === 1 ? "Working, one risk." : `Working, ${warnings.length} risks.`,
              text: `The worst: ${titleOf(worstAlert)}.`,
              tone: "warn",
            }
          : worstFigure
            ? { headline: "Working, one thing to watch.", text: worstFigure.says, tone: worstFigure.tone as Tone }
            : {
                headline: "Everything is working.",
                text: "No critical or warning alert is open. Nothing needs you.",
                tone: "ok",
              };

    const levels = [
      critical.length > 0 ? `${critical.length} critical` : "",
      warnings.length > 0 ? count(warnings.length, "warning") : "",
    ].filter(Boolean);

    return {
      verdict,
      start: worstAlert ? "needs" : undefined,
      parts: {
        state:
          levels.length === 0
            ? "No critical or warning alert is open: the verdict says all is healthy, unless something stopped reporting."
            : `The verdict counts the problems behind ${levels.join(" and ")}, an incident's alerts as one.`,
        ...(onBoard.has("figures") ? {} : { figures: notOnBoard("figures", page) }),
        needs: worstAlert
          ? `First: ${titleOf(worstAlert)}. Its card says what it means; its next step opens how to fix it.`
          : "Nothing is open, so there is no card.",
        ...(onBoard.has("activity") ? {} : { activity: notOnBoard("activity", page) }),
        needsYou: readNeedsYou(onBoard.has("needsYou") ? overview.needsYou : null),
      },
      figures,
    };
  },
  more: {
    flow: ["Your services, hosts, and databases", "OpenTelemetry", "Veyra, as it arrives"],
    terms: [
      {
        term: "Map and city",
        meaning:
          "The Dependency map tile is what Veyra sees, laid out from telemetry and never edited; a quiet block fades for 7 days. The City look draws a topology map instead: its zones are districts and its blocks buildings, where the map puts them, and people who may edit topology maps move them there and Save the map.",
      },
      {
        term: "Topology tile",
        meaning:
          "A topology map your team keeps (Maps → Topology), drawn fitted to the tile with its linked blocks' health; pick which map beside its title. A block or a line opens the map with it selected. The Dependency map tile shows what Veyra sees instead, and its title opens its own page.",
      },
      {
        term: "Selected flow",
        meaning:
          "Click a line on the expanded map to see its calls in the panel beside it: calls, failures, p95, a bar per minute, and its failed and slowest calls, each opening its trace. Hover a call for all of it. Drag the panel's left edge, or focus it and use the arrow keys, to make it wider; double-click it to put it back.",
      },
      {
        term: "Silent",
        meaning: "Sent nothing lately. A stopped service or machine, or one whose agent or exporter stopped.",
      },
      {
        term: "Error rate",
        meaning: "The share of HTTP requests answered with a server error (5xx). Client errors (4xx) are not counted.",
      },
      {
        term: "Availability",
        meaning: "The share of days without a critical alert on any service, from the alert history.",
      },
    ],
    guide,
  },
};
