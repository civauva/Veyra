import { Link, useParams } from "react-router";

import { alertTitle } from "../alerts/ruleWords";
import { severityWord } from "../home/homeFormat";
import { formatClock } from "../logs/format";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { IncidentActConfirm, IncidentMessages, IncidentQuiet } from "./IncidentParts";
import { momentWords, stateWords, useMayAcknowledge } from "./incidentWords";
import { useIncident } from "./useIncidents";
import "./incidents.css";

/**
 * One incident (ADR 0026) as every look shows it by default: its state with Acknowledge, whether it is quiet, its
 * alerts, and its timeline; Advanced adds its messages to channels (ADR 0064). A message's link asks its one question
 * at the top. The Console look draws its own, with the context around it.
 */
export function IncidentScreen() {
  const { id = "" } = useParams();
  const [viewMode] = useViewMode();
  const view = useIncident(id);
  const mayAcknowledge = useMayAcknowledge();
  const details = view.details;

  if (view.notFound) {
    return (
      <main className="incidents">
        <ScreenBar trail={[{ label: "Incidents", to: "/incidents" }, { label: "Not found" }]} />
        <p>This incident does not exist, or it was deleted with its alerts.</p>
      </main>
    );
  }

  return (
    <main className="incidents" data-view={viewMode}>
      <ScreenBar trail={[{ label: "Incidents", to: "/incidents" }, { label: details?.incident.key ?? "…" }]} view />
      {!details ? (
        <p>Reading the incident…</p>
      ) : (
        <>
          <IncidentActConfirm incident={details.incident} mayAct={mayAcknowledge} act={view.act} />
          <h1>{details.incident.title}</h1>
          <p className="incidents-lead">
            <span className="mono">{details.incident.key}</span> · {stateWords(details.incident)} · opened{" "}
            {formatClock(details.incident.openedAt)}
          </p>
          <IncidentQuiet incident={details.incident} />
          {mayAcknowledge && details.incident.state !== "resolved" && (
            <button
              type="button"
              className="button"
              disabled={view.saving}
              onClick={() => view.setAcknowledged(details.incident.state !== "acknowledged")}
            >
              {details.incident.state === "acknowledged" ? "Take back the acknowledgement" : "Acknowledge"}
            </button>
          )}
          {view.error && (
            <p className="incidents-error" role="alert">
              {view.error}
            </p>
          )}
          <h2>Alerts</h2>
          <ul className="incidents-list">
            {details.alerts.map((alert) => (
              <li key={alert.id} className={severityWord(alert.worst)}>
                <Link to={`/alerts/${encodeURIComponent(alert.id)}`}>
                  {alertTitle(
                    alert.rule,
                    alert.block,
                    alert.resolvedAt ? alert.peak : alert.value,
                    alert.resolvedAt !== null,
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <h2>Timeline</h2>
          <ol className="incidents-timeline">
            {details.timeline.map((moment, index) => (
              <li key={index}>
                <span className="mono">{formatClock(moment.at)}</span> {momentWords(moment)}
                {moment.actor ? ` · ${moment.actor}` : ""}
              </li>
            ))}
          </ol>
          <div className="advanced-only">
            <IncidentMessages messages={details.messages} openedAt={details.incident.openedAt} />
          </div>
        </>
      )}
    </main>
  );
}
