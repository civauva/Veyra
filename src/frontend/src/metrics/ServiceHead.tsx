import { useShell } from "../app/shellContext";
import type { AlertListItem, ThingSummary } from "../api/types";
import { alertState } from "../things/heroState";
import { ThingHero, type HeroAction, type HeroFact } from "../things/ThingHero";
import { AreaStrip, ThingLine, type AreaChoice } from "../things/ThingParts";
import { useThingSummary } from "../things/useThingSummary";
import { useOpenAlerts } from "./database/useOpenAlerts";

/** A service's areas (ADR 0058), in their own order; the strip puts the worst first. */
export const serviceAreas: AreaChoice[] = [
  { id: "now", label: "Now" },
  { id: "routes", label: "Routes" },
  { id: "runtime", label: "Runtime", advanced: true },
  { id: "dependencies", label: "Dependencies", advanced: true },
  { id: "logs", label: "Logs", advanced: true },
  { id: "checks", label: "Checks" },
];

/** A browser app's Clicks area (ADR 0086): where each action's time goes, and the catch list. */
export const clicksArea: AreaChoice = { id: "clicks", label: "Clicks" };

/**
 * The areas a service's page offers: its own, and Clicks after Routes for a browser app (ADR 0086).
 *
 * @param browserApp - Whether the service is a browser app.
 * @returns The areas, Now first.
 */
export function serviceAreasOf(browserApp: boolean): AreaChoice[] {
  if (!browserApp) {
    return serviceAreas;
  }

  const routes = serviceAreas.findIndex((area) => area.id === "routes");

  return [...serviceAreas.slice(0, routes + 1), clicksArea, ...serviceAreas.slice(routes + 1)];
}

/** What {@link useServiceThing} gives a service's pages. */
export interface ServiceThing {
  /** Its open alerts, for the row, the banner, and the rail; null until read. */
  alerts: AlertListItem[] | null;
  /** Its summary, for the line and the strip; null until read. */
  summary: ThingSummary | null;
  /** Where its page is, which is its Now. */
  base: string;
  /** Its id, `service:environment:name`, as its pin and the Advice list name it (ADR 0067). */
  id: string;
  /** Where one of its areas is. */
  pathOf: (area: string) => string;
}

/**
 * What a service's page and its items' pages share: its open alerts, its summary, and where its areas are.
 *
 * @param service - The service.
 * @param environment - Its environment, or null.
 * @returns The alerts, the summary, and the paths.
 */
export function useServiceThing(service: string, environment: string | null): ServiceThing {
  const { status } = useShell();
  // Read once for the banner and the rail beside the screen, so the two never disagree (VEY-63).
  const { alerts } = useOpenAlerts("service", service);
  // The strip's states follow the open alerts, which the shell's live snapshot counts.
  const summary = useThingSummary("service", service, environment, status.snapshot?.counts);
  const base = `/services/${encodeURIComponent(service)}`;
  const id = `service:${environment ?? status.environment ?? ""}:${service}`;

  return { alerts, summary, base, id, pathOf: (area: string) => (area === "now" ? base : `${base}/${area}`) };
}

/** Props for {@link ServiceHead}. */
export interface ServiceHeadProps {
  /** The service. */
  service: string;
  /** What the page read about the service, with its id, which names its environment. */
  thing: ServiceThing;
  /** The area marked on the strip: the open one, or the one an item belongs to. */
  open: string;
  /** Its facts under the line, when the page read them. */
  facts?: HeroFact[];
  /** Its own actions after the pin, such as opening its logs. */
  actions?: HeroAction[];
  /**
   * Whether the Assistant explains the page (ADR 0070): the header and the strip are then its first two parts, marked
   * with their numbers. Left out on an item's page, such as a route's, which has no entry yet.
   */
  marked?: boolean;
  /** Whether it is a browser app, whose strip offers Clicks (ADR 0086). */
  browserApp?: boolean;
}

/**
 * A service's header and strip of areas (ADR 0058, VEY-192): the header every kind wears, with its picture, name and
 * state, line, facts, pin, and actions, then its areas with the open one marked. A service's page and the pages of its
 * items, such as a route, draw the same head, so drilling in never loses the service.
 *
 * @param props - The service, what was read about it, and the area to mark.
 */
export function ServiceHead({
  service,
  thing,
  open,
  facts = [],
  actions = [],
  marked = false,
  browserApp = false,
}: ServiceHeadProps) {
  const { alerts, summary, pathOf } = thing;
  const hero = (
    <ThingHero
      kind="service"
      name={service}
      state={alertState(alerts, service)}
      pin={thing.id}
      line={summary && <ThingLine summary={summary} pathOf={pathOf} />}
      facts={facts}
      actions={actions}
    />
  );
  // An open Clicks area stays on the strip while the vitals that say it is a browser app are read.
  const areas = serviceAreasOf(browserApp || open === clicksArea.id);
  const strip = <AreaStrip areas={areas} open={open} summary={summary} pathOf={pathOf} />;

  if (!marked) {
    return (
      <>
        {hero}
        {strip}
      </>
    );
  }

  return (
    <>
      <div data-assistant-part="state" className="as-part-frame">
        {hero}
      </div>
      <div data-assistant-part="areas" className="as-part-frame">
        {strip}
      </div>
    </>
  );
}
