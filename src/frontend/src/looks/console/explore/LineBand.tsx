import type { LineHistory, LineInsight, LogEntry } from "../../../api/types";
import { formatClock, formatInstant, formatUtc } from "../../../logs/format";
import { levelName } from "../../../logs/levelWords";
import { messageTokens } from "../../../logs/messageTokens";
import { shortDate } from "../../../time/zone";
import { isHidden } from "../../../ui/hidden";
import { ConsoleIcon, type ConsoleIconName } from "../ConsoleIcon";

/** The picture of each error Veyra knows (ADR 0062): a lock for deadlocks, a clock for waits, a database for links. */
const pictures: Record<string, ConsoleIconName> = {
  "sqlserver-deadlock-victim": "lock",
  "postgres-deadlock": "lock",
  "sqlserver-lock-timeout": "clock",
  "sql-command-timeout": "clock",
  "http-client-timeout": "clock",
  "connection-pool-exhausted": "database",
  "sqlserver-unreachable": "database",
};

/** The error number each known error has, which its sub line names. */
const errorNumbers: Record<string, string> = {
  "sqlserver-deadlock-victim": "error 1205",
  "sqlserver-lock-timeout": "error 1222",
  "postgres-deadlock": "error 40P01",
};

/** Props for {@link LineBand}. */
export interface LineBandProps {
  /** The line. */
  entry: LogEntry;
  /** What Veyra knows about it, or null while it is read or when it could not be. */
  insight: LineInsight | null;
}

/**
 * The band an opened line starts with, on its level's tint (ADR 0062): a picture of what went wrong, the level, the
 * service, and the full time in capitals, then what happened in one sentence when Veyra knows the error, the step and
 * the exception that said it, and pills for how often lines like it came and since which version. A line Veyra knows
 * nothing more about keeps the picture of its level and its exception's name.
 *
 * @param props - The line and what Veyra knows about it.
 */
export function LineBand({ entry, insight }: LineBandProps) {
  const diagnosis = insight?.diagnosis ?? null;
  const exception = shortType(entry.attributes["exception.type"]);
  const step = failedStep(entry.body);
  const headline = diagnosis?.headline ?? exception;
  const sub = [step, diagnosis ? exception : null, diagnosis ? errorNumbers[diagnosis.id] : null].filter(
    (part): part is string => !!part,
  );
  const picture = (diagnosis && pictures[diagnosis.id]) ?? levelPicture(entry.severity);

  return (
    <div className="ex-line-band">
      <span className="ex-line-picture" aria-hidden="true">
        <ConsoleIcon name={picture} size={22} />
      </span>
      <div className="ex-line-title">
        <p className="ex-line-caps">
          <span className="ex-line-level">{levelName[entry.severity]}</span>
          <span aria-hidden="true"> · </span>
          <span>{entry.serviceName}</span>
          <span aria-hidden="true"> · </span>
          <time className="ex-line-time" dateTime={entry.timestamp} title={formatUtc(entry.timestamp)}>
            {formatInstant(entry.timestamp)}
          </time>
        </p>
        {headline && <h3 className="ex-line-headline">{headline}</h3>}
        {sub.length > 0 && <p className="ex-line-sub">{sub.join(" · ")}</p>}
      </div>
      {insight?.history && <Pills history={insight.history} />}
    </div>
  );
}

/** How often lines like it came in the 24 hours up to it, and since when or which version. */
function Pills({ history }: { history: LineHistory }) {
  const total = history.hours.reduce((sum, hour) => sum + hour.count, 0);
  const firstDay = history.days[0]?.at ?? null;
  // A first sighting on the oldest day read may be older still, so it says nothing of when they began.
  const began = history.firstSeen && firstDay && history.firstSeen.slice(0, 10) > firstDay.slice(0, 10);

  return (
    <ul className="ex-line-pills" aria-label="Seen before">
      <li className={total > 1 ? "ex-pill hot" : "ex-pill"}>
        <ConsoleIcon name="repeat" size={13} />
        {total > 1 ? `${total}× in 24 h` : "First in 24 h"}
      </li>
      {began && history.firstSeen && (
        <li className="ex-pill" title={`First seen ${shortDate(history.firstSeen)} ${formatClock(history.firstSeen)}`}>
          <ConsoleIcon name="tag" size={13} />
          {history.firstVersion ? `since ${history.firstVersion}` : `since ${shortDate(history.firstSeen)}`}
        </li>
      )}
    </ul>
  );
}

/** The last part of a type's name: `SqlException` of `Microsoft.Data.SqlClient.SqlException`. */
function shortType(type: string | undefined): string | null {
  return type ? (type.split(".").at(-1) ?? type) : null;
}

/** The step a message says failed, such as `ControllingBoardImportJobStep`; null when it names none. */
function failedStep(body: string): string | null {
  if (isHidden(body)) {
    return null;
  }

  const failed = messageTokens(body).find((token) => token.kind === "failed");

  return failed
    ? (failed.text
        .replace(/ FAILED$/, "")
        .split(".")
        .at(-1) ?? null)
    : null;
}

/** The picture of a level, for a line whose error Veyra does not know. */
function levelPicture(severity: LogEntry["severity"]): ConsoleIconName {
  switch (severity) {
    case "Fatal":
    case "Error":
    case "Warning":
      return "incidents";
    default:
      return "logs";
  }
}
