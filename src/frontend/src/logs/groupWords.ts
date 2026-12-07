import type { LogQueryMeasure, LogQueryStage, LogQueryStageField } from "../api/types";
import { addTerm, termText } from "./queryText";

/**
 * A query without its stage: the terms that find the lines a grouping counts (ADR 0060 section 1).
 *
 * @param query - The query as written.
 * @param stage - Its stage, as the server parsed it.
 * @returns The terms, trimmed; empty when the query is the stage alone.
 */
export function withoutStage(query: string, stage: LogQueryStage): string {
  return query.slice(0, stage.start).trim();
}

/**
 * The query that finds one group's lines: the terms, narrowed to each value of the group, without the stage. A group
 * opens its lines with it (ADR 0058: every bar and row opens what it stands for).
 *
 * @param query - The query as written.
 * @param stage - Its stage.
 * @param values - The group's values, in the stage's order.
 * @returns The query, or null when a value cannot be written as a term: lines without an environment.
 */
export function groupQuery(query: string, stage: LogQueryStage, values: (string | null)[]): string | null {
  let narrowed = withoutStage(query, stage);

  for (const [index, field] of stage.groupBy.entries()) {
    const value = values[index];

    if (value === null || value === undefined) {
      return null;
    }

    narrowed = addTerm(narrowed, valueTerm(field, value));
  }

  return narrowed;
}

/** The term that keeps lines with one value of a field. */
function valueTerm(field: LogQueryStageField, value: string): string {
  switch (field.field) {
    case "attribute":
      return termText("attribute", value, ":", field.name);
    case "level":
      return termText("level", value.toLowerCase());
    default:
      return termText(field.field, value);
  }
}

/**
 * A group's name: its values joined, as "production · acme".
 *
 * @param values - The group's values.
 * @returns The name; "Every line" for a measure without fields.
 */
export function groupLabel(values: (string | null)[]): string {
  if (values.length === 0) {
    return "Every line";
  }

  return values.map((value) => value ?? "No environment").join(" · ");
}

/**
 * A measure in words, as written: "p95 of Elapsed".
 *
 * @param measure - The measure.
 * @returns The words.
 */
export function measureWords(measure: LogQueryMeasure): string {
  return `${measure.kind} of ${measure.field.name}`;
}

/**
 * What a stage counts, in words: "by env and Tenant", "p95 of Elapsed", or both.
 *
 * @param stage - The stage.
 * @returns The words.
 */
export function stageWords(stage: LogQueryStage): string {
  const by = stage.groupBy.length > 0 ? `by ${stage.groupBy.map((field) => field.name).join(" and ")}` : null;
  const measured = stage.measure ? measureWords(stage.measure) : null;

  return [by, measured].filter(Boolean).join(", ");
}

/**
 * A measured figure as people read it: whole numbers as they are, others to three significant figures after the
 * point, and thousands grouped.
 *
 * @param value - The figure.
 * @returns The text.
 */
export function formatMeasure(value: number): string {
  if (Number.isInteger(value)) {
    return value.toLocaleString("en");
  }

  return Math.abs(value) >= 100
    ? value.toLocaleString("en", { maximumFractionDigits: 1 })
    : value.toLocaleString("en", { maximumSignificantDigits: 3 });
}
