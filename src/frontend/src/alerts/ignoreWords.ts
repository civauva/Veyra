import type { AlertIgnore, AlertRule, BlockKind } from "../api/types";
import { ruleName, serverName } from "./ruleWords";
import { isLogRule } from "./logRules";

/** The line an ignore starts from: a rule's alert on a block and, maybe, a part of it (ADR 0031). */
export interface IgnoreLine {
  /** The rule. */
  rule: AlertRule;
  /** The kind of block. */
  kind: BlockKind;
  /** The block's name, as its alerts name it. */
  name: string;
  /** The part, such as a disk; null for none. */
  part: string | null;
}

/** One way to ignore a line, as the menu offers it. */
export interface IgnoreChoice {
  /** The part it covers; null for every part of the target. */
  part: string | null;
  /** The choice, for example `Ignore this line`. */
  title: string;
  /** What it covers, for example `Every disk of web-01`. */
  detail: string;
}

/** How long an ignore lasts, as the menu offers it; until undone is the default. */
export const ignoreDurations: ReadonlyArray<{ label: string; hours: number | null }> = [
  { label: "1 hour", hours: 1 },
  { label: "1 day", hours: 24 },
  { label: "1 week", hours: 168 },
  { label: "Until I undo it", hours: null },
];

/** What a kind of target is called in a sentence: `every disk of this host`, `only this server`. */
const kindNouns: Record<BlockKind, string> = {
  service: "service",
  host: "host",
  database: "server",
  container: "container",
  check: "uptime check",
};

/** What the parts of a rule's lines are, or null when its lines have none. */
function partNoun(rule: AlertRule): string | null {
  switch (rule) {
    case "disk-space":
    case "disk-filling":
      return "disk";
    case "container-restarts":
    case "container-memory":
      return "host";
    case "db-backup-age":
    case "db-long-query":
    case "db-wraparound":
      return "database";
    case "db-agent-job":
    case "job-failed":
      return "job";
    default:
      return null;
  }
}

/** A target's name as people say it: a database server with its engine. */
function targetName(kind: BlockKind, name: string): string {
  return kind === "database" ? serverName(name) : name;
}

/** A rule's name inside a sentence: lower case, unless it starts with an acronym such as `SQL`. */
function inSentence(rule: AlertRule): string {
  const name = ruleName(rule);

  return /^[A-Z]{2}/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1);
}

/**
 * The ways to ignore a line (ADR 0031): the line itself when it is about a part, and the rule on the whole target.
 * Turning the rule off everywhere is {@link ruleEverywhere}, for Admins.
 *
 * @param line - The line.
 * @returns The choices, the narrowest first.
 */
export function ignoreChoices(line: IgnoreLine): IgnoreChoice[] {
  // The menu names the server alone, as people do beside its alert: its kind shows in the picture.
  const target = line.kind === "database" ? line.name.split(" ").slice(1).join(" ") : line.name;
  const rule = inSentence(line.rule);
  const whole: IgnoreChoice = {
    part: null,
    title: `Ignore ${rule} on ${target}`,
    detail:
      line.kind === "container" && line.part !== null
        ? "On every host"
        : line.part !== null
          ? `Every ${partNoun(line.rule) ?? (line.kind === "database" ? "database" : "part")} of this ${kindNouns[line.kind]}`
          : `Only this ${kindNouns[line.kind]}`,
  };

  if (line.part === null) {
    return [whole];
  }

  // A container's part is the host it runs on.
  const what = line.kind === "container" ? `${target} on ${line.part}` : `${line.part} on ${target}`;

  return [{ part: line.part, title: "Ignore this line", detail: `${ruleName(line.rule)} of ${what}` }, whole];
}

/**
 * The choice that turns a rule off for every target, on the Settings screen.
 *
 * @param rule - The rule.
 * @returns For example `Turn off disk space everywhere`.
 */
export function ruleEverywhere(rule: AlertRule): string {
  return `Turn off ${inSentence(rule)} everywhere`;
}

/**
 * What turning a rule off everywhere does, under that choice.
 *
 * @param kind - The kind of target the rule watches.
 * @param rule - The rule: one on a log query is switched off on its own page, by Editors (ADR 0060).
 * @returns For example `The rule stops for every host · Admin`.
 */
export function ruleEverywhereDetail(kind: BlockKind, rule?: AlertRule): string {
  return rule !== undefined && isLogRule(rule)
    ? "Switch it off on its page · Editor"
    : `The rule stops for every ${kindNouns[kind]} · Admin`;
}

/**
 * What an ignore covers, for its row.
 *
 * @param ignore - The ignore.
 * @returns For example `web-01 · /boot`, `web-01 · every disk`, or `payments`.
 */
export function ignoreScope(ignore: AlertIgnore): string {
  const target = targetName(ignore.kind, ignore.name);

  if (ignore.part !== null) {
    return `${target} · ${ignore.part}`;
  }

  const noun = partNoun(ignore.rule);

  return noun ? `${target} · every ${noun}` : target;
}

/**
 * How long an ignore still lasts.
 *
 * @param ignore - The ignore.
 * @param now - The time now.
 * @returns For example `until undone`, `40 min left`, `6 h left`, or `3 days left`.
 */
export function ignoreLasts(ignore: AlertIgnore, now: Date): string {
  if (ignore.until === null) {
    return "until undone";
  }

  const minutes = Math.max(1, Math.round((Date.parse(ignore.until) - now.getTime()) / 60_000));

  if (minutes < 60) {
    return `${minutes} min left`;
  }

  const hours = Math.round(minutes / 60);

  if (hours < 48) {
    return `${hours} h left`;
  }

  return `${Math.round(hours / 24)} days left`;
}

/**
 * What an ignore covers, for a row on its target's screen, where the target goes without saying.
 *
 * @param ignore - The ignore.
 * @returns For example `Disk space · /boot`, `Disk space · every disk`, or `Error rate`.
 */
export function ignoreOnTarget(ignore: AlertIgnore): string {
  const rule = ruleName(ignore.rule);

  if (ignore.part !== null) {
    return `${rule} · ${ignore.part}`;
  }

  const noun = partNoun(ignore.rule);

  return noun ? `${rule} · every ${noun}` : rule;
}
