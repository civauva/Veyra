import type { AlertBlock, AlertDetails } from "../api/types";
import { quoteValue } from "../logs/queryText";
import { blockLink } from "./alertFigures";

/*
 * Where the marks of the alert screens lead (ADR 0058): a moment of an alert's chart to the logs or the traces of that
 * minute in Explore, a route to its own page, a disk to its host's resources, and the thing an alert is about to its
 * page. Every address carries its own window, or the range the address holds now through carryTime.
 */

/** A window of time, as ISO instants. */
export interface Window {
  /** Its start. */
  from: string;
  /** Its end. */
  to: string;
}

/**
 * Explore's logs for a query over a window (ADR 0058): `/explore/logs?q=…&from=…&to=…`.
 *
 * @param query - The query, in the language of ADR 0024.
 * @param window - The window.
 * @returns The address.
 */
export function exploreLogs(query: string, window: Window): string {
  return `/explore/logs?${new URLSearchParams({ q: query, from: window.from, to: window.to }).toString()}`;
}

/**
 * Explore's traces for a query over a window (ADR 0058): `/explore/traces?q=…&from=…&to=…`, in an order of the trace
 * list (ADR 0057) when one is given, as `-duration` for the slowest first.
 *
 * @param query - The query, in the language of ADR 0024.
 * @param window - The window.
 * @param order - The order, or none for the list's own.
 * @returns The address.
 */
export function exploreTraces(query: string, window: Window, order?: string): string {
  const params = new URLSearchParams({ q: query, from: window.from, to: window.to });

  if (order) {
    params.set("order", order);
  }

  return `/explore/traces?${params.toString()}`;
}

/**
 * The query for what an alert's service sent: its service, and its environment when it has one.
 *
 * @param alert - The alert.
 * @returns For example `service:payments-gateway env:production`.
 */
export function serviceQuery(alert: Pick<AlertDetails, "block" | "service" | "environment">): string {
  const service = `service:${quoteValue(alert.service ?? alert.block.name)}`;

  return alert.environment ? `${service} env:${quoteValue(alert.environment)}` : service;
}

/**
 * The query for an alert's service's errors, the records its error-rate rule counts.
 *
 * @param alert - The alert.
 * @returns For example `service:payments-gateway env:production level>=error`.
 */
export function errorQuery(alert: Pick<AlertDetails, "block" | "service" | "environment">): string {
  return `${serviceQuery(alert)} level>=error`;
}

/**
 * The window of one step of a chart whose points are stamped at their end, as an alert's error rate is.
 *
 * @param end - The point's time: the end of its step.
 * @param stepSeconds - The step's length.
 * @returns The step.
 */
export function stepEndingAt(end: string, stepSeconds: number): Window {
  const to = Date.parse(end);

  return { from: new Date(to - stepSeconds * 1000).toISOString(), to: new Date(to).toISOString() };
}

/**
 * The window of one step of a chart whose points are stamped at their start, as request durations and disks are.
 *
 * @param start - The point's time: the start of its step.
 * @param stepSeconds - The step's length.
 * @returns The step.
 */
export function stepStartingAt(start: string, stepSeconds: number): Window {
  const from = Date.parse(start);

  return { from: new Date(from).toISOString(), to: new Date(from + stepSeconds * 1000).toISOString() };
}

/**
 * The window around a moment, such as the minute an alert opened: a step before it to a step after it.
 *
 * @param at - The moment.
 * @param stepSeconds - The step's length; a minute when left out.
 * @returns The window.
 */
export function around(at: string, stepSeconds = 60): Window {
  const moment = Date.parse(at);

  return {
    from: new Date(moment - stepSeconds * 1000).toISOString(),
    to: new Date(moment + stepSeconds * 1000).toISOString(),
  };
}

/**
 * The page of the thing an alert is about (ADR 0058): its service, host, database server, container, or check.
 *
 * @param block - The thing.
 * @returns Its address.
 */
export function thingOf(block: AlertBlock): string {
  return blockLink(block).to;
}

/**
 * A route's own page under its service (ADR 0058): `/services/orders-api/routes/POST%20%2Forders`.
 *
 * @param service - The service.
 * @param method - The HTTP method, when sent.
 * @param route - The route template.
 * @returns The address.
 */
export function routePath(service: string, method: string | null, route: string): string {
  const name = method ? `${method} ${route}` : route;

  return `/services/${encodeURIComponent(service)}/routes/${encodeURIComponent(name)}`;
}

/**
 * A host's resources, where its disks are (ADR 0058).
 *
 * @param host - The host.
 * @returns The address.
 */
export function hostResources(host: string): string {
  return `/hosts/${encodeURIComponent(host)}/resources`;
}

/**
 * An address with a window of its own, replacing the range: the moment a mark stands for, not the screen's range.
 *
 * @param path - The address, with its own query parameters.
 * @param window - The window.
 * @returns The address with `from` and `to`.
 */
export function withWindow(path: string, window: Window): string {
  const mark = path.indexOf("?");
  const params = new URLSearchParams(mark < 0 ? "" : path.slice(mark + 1));

  params.delete("range");
  params.set("from", window.from);
  params.set("to", window.to);

  return `${mark < 0 ? path : path.slice(0, mark)}?${params.toString()}`;
}

/** The longest phrase a message lends a query; a query is at most 2,000 characters, and the start finds the record. */
const phraseLength = 200;

/**
 * A message as a quoted phrase of a query: its first line, cut at a word near 200 characters. A phrase finds every
 * record that contains it, so the start of a long message, without its stack trace, still finds the records.
 *
 * @param message - The message, as the records say it.
 * @returns The phrase, quoted, as `"Timeout calling card-processor"`.
 */
export function messagePhrase(message: string): string {
  const line = (message.split(/\r?\n/, 1)[0] ?? "").trim();
  const cut = line.lastIndexOf(" ", phraseLength);
  const phrase =
    line.length <= phraseLength ? line : (cut > 0 ? line.slice(0, cut) : line.slice(0, phraseLength)).trimEnd();

  // Always quoted, so a message of one word, such as OR, is a phrase and not a word of the language.
  return `"${phrase.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
