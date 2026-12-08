import type { TraceSpan } from "../../../api/types";
import { databaseOf, errorCode, requestCancelledId, type TraceStory } from "../../../traces/traceStory";
import { ConsoleIcon, type ConsoleIconName } from "../ConsoleIcon";

/** One place the failed request passed: the caller, the service, or what the service called. */
interface PathNode {
  /** Its icon. */
  icon: ConsoleIconName;
  /** Its name, as "vpower2-api". */
  name: string;
  /** A word under it, as "on VPowerWeb". */
  note: string | null;
}

/** One numbered step between two places. */
interface PathStep {
  /** Its number, in the order things happened. */
  number: number;
  /** What happened, as "cancels the query". */
  words: string;
  /** Whether it is where the error came from or went, drawn red. */
  bad: boolean;
  /** The two places it runs between, for screen readers, as "Browser to vpower2-api". */
  between: string;
}

/** Props for {@link FailurePath}. */
export interface FailurePathProps {
  /** What the trace tells. */
  story: TraceStory;
  /** The request's own span. */
  root: TraceSpan;
}

/**
 * The failed request as the places it passed (VEY-217): the caller, the service, and what the service called, with the
 * steps between them numbered in the order they happened, there and back, and the service's own code where the error
 * went unhandled. The steps are also a list in that order for screen readers.
 */
export function FailurePath({ story, root }: FailurePathProps) {
  const failed = story.failed && story.failed !== root ? story.failed : null;
  const database = failed ? databaseOf(failed) : null;
  const cancelled = story.diagnosis?.id === requestCancelledId;
  const answered = story.status ? `answers ${story.status}` : "fails";
  const frame = story.frames[0]?.place?.replace(":line ", ":") ?? null;
  const nodes: PathNode[] = [
    {
      icon: story.caller === "Browser" ? "monitor" : "route",
      name: story.caller,
      note: cancelled ? "went away" : null,
    },
    { icon: "services", name: root.service, note: root.host ? `on ${root.host}` : null },
    ...(failed
      ? [
          {
            icon: (database ? "database" : "services") as ConsoleIconName,
            name: database?.engine ?? failed.attributes["server.address"] ?? failed.service,
            note: database?.name ?? null,
          },
        ]
      : []),
  ];
  const [caller, service, called] = nodes.map((node) => node.name);
  const toService = `${caller} to ${service}`;
  const toCaller = `${service} to ${caller}`;
  // Steps 1 and 4 run between the caller and the service, 2 and 3 between the service and what it called.
  const steps: PathStep[] = failed
    ? [
        { number: 1, words: cancelled ? "aborts the request" : "sends the request", bad: false, between: toService },
        {
          number: 2,
          words: cancelled ? "cancels the query" : database ? "runs the query" : "calls",
          bad: false,
          between: `${service} to ${called}`,
        },
        { number: 3, words: errorOf(story, failed), bad: true, between: `${called} to ${service}` },
        { number: 4, words: cancelled ? `unhandled, ${answered}` : answered, bad: true, between: toCaller },
      ]
    : [
        { number: 1, words: "sends the request", bad: false, between: toService },
        { number: 2, words: answered, bad: true, between: toCaller },
      ];
  const [first, second, third, fourth] = steps;

  return (
    <div className="tr-path">
      <ol className="visually-hidden" aria-label="What happened, in order">
        {steps.map((step) => (
          <li key={step.number}>
            {step.between}: {step.words}
          </li>
        ))}
      </ol>
      <div className="tr-path-drawing" aria-hidden="true">
        <Node node={nodes[0]} />
        <Link out={first} back={failed ? fourth : second} />
        <div className="tr-path-node-wrap">
          <Node node={nodes[1]} />
          {frame && <span className="tr-path-code">{frame}</span>}
        </div>
        {failed && (
          <>
            <Link out={second} back={third} />
            <Node node={nodes[2]} bad />
          </>
        )}
      </div>
    </div>
  );
}

/** The words of the error between the service and what it called, as "error 3980" or the exception's type. */
function errorOf(story: TraceStory, failed: TraceSpan): string {
  const code = errorCode(story, failed);

  return /^\d+$/.test(code) ? `error ${code}` : code;
}

/** One place of the path. */
function Node({ node, bad = false }: { node: PathNode | undefined; bad?: boolean }) {
  if (!node) {
    return null;
  }

  return (
    <div className={bad ? "tr-path-node bad" : "tr-path-node"}>
      <span className="tr-path-icon">
        <ConsoleIcon name={node.icon} />
      </span>
      <b>{node.name}</b>
      {node.note && <small>{node.note}</small>}
    </div>
  );
}

/** The two steps between two places: the one going out on top, the one coming back under it. */
function Link({ out, back }: { out: PathStep | undefined; back: PathStep | undefined }) {
  return (
    <div className="tr-path-link">
      {out && <Step step={out} direction="out" />}
      {back && <Step step={back} direction="back" />}
    </div>
  );
}

/** One numbered step on its arrow. */
function Step({ step, direction }: { step: PathStep; direction: "out" | "back" }) {
  return (
    <p className={`tr-path-step ${direction}${step.bad ? " bad" : ""}`}>
      <span className="tr-path-words">
        <b>{step.number}</b>
        {step.words}
      </span>
      <i className="tr-path-arrow" />
    </p>
  );
}
