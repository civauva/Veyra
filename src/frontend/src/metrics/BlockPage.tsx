import type { ReactNode } from "react";

import type { AlertListItem, BlockKind } from "../api/types";
import { useEmbedded } from "../ui/embedded";
import { NeedsYou } from "./NeedsYou";
import "./blockPage.css";

/** Props for {@link BlockPage}. */
export interface BlockPageProps {
  /** Whether the screen is about a host, a service, or a database server. */
  kind: BlockKind;
  /** Its block name; for a database server, its engine and server. */
  name: string;
  /** Its open alerts, the worst first as the server sends them, or null while they are read or could not be. */
  alerts: AlertListItem[] | null;
  /** The open area of the page, whose alerts the panel lists; `now`, which lists them all, when left out. */
  area?: string;
  /** The open area's name, as the strip says it. */
  areaLabel?: string;
  /** The page's header and strip of areas, drawn first at the full width. */
  head?: ReactNode;
  /** The screen's content: its banner, tabs, and panels. */
  children: ReactNode;
}

/**
 * The content of a host, service, or database server screen (VEY-201): its header and strip at the full width, then
 * what needs you, the open alerts the open area's count covers, then the content. The alerts are part of the content at
 * every width, rather than a rail beside it that squeezed the header. Inside an incident (ADR 0058) the incident lists
 * the alerts, so the panel is left out.
 *
 * @param props - The thing, its open alerts, the open area, its header, and its content.
 * @returns The page's content.
 */
export function BlockPage({ kind, name, alerts, area = "now", areaLabel = "Now", head, children }: BlockPageProps) {
  const embedded = useEmbedded();

  return (
    <div className="block-page">
      {head}
      {alerts !== null && !embedded && (
        <NeedsYou kind={kind} name={name} alerts={alerts} area={area} areaLabel={areaLabel} />
      )}
      {children}
    </div>
  );
}
