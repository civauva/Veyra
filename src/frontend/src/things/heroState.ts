import type { AlertSeverity } from "../api/types";
import type { HeroState } from "./ThingHero";

/**
 * A thing's header pill from its open alerts (VEY-192): `Healthy` with none, else the worst of them with how many are
 * open, leading to them, each with what it means and how to fix it (VEY-83).
 *
 * @param alerts - The thing's open alerts; null or undefined until read.
 * @param name - What the alerts are searched by, such as the thing's name.
 * @returns The pill, or null until the alerts are read.
 */
export function alertState(
  alerts: readonly { severity: AlertSeverity }[] | null | undefined,
  name: string,
): HeroState | null {
  if (!alerts) {
    return null;
  }

  if (alerts.length === 0) {
    return { tone: "ok", words: "Healthy" };
  }

  const to = `/alerts?${new URLSearchParams({ state: "open", q: name }).toString()}`;
  const critical = alerts.some((alert) => alert.severity === "Critical");
  const warning = alerts.some((alert) => alert.severity === "Warning");

  // Advice is a recommendation and never makes a thing look worse (ADR 0061): only advice open keeps it healthy.
  if (!critical && !warning) {
    return { tone: "ok", words: `Healthy · ${alerts.length} advice`, to };
  }

  return {
    tone: critical ? "bad" : "warn",
    words: `${critical ? "Critical" : "Warning"} · ${alerts.length} open`,
    to,
  };
}
