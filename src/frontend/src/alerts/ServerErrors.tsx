import type { AlertDetails, ServerError } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { ServerErrorTable } from "./AlertBreakdowns";

/** Props for {@link ServerErrors}. */
interface ServerErrorsProps {
  /** The alert, with the errors its rule counted. */
  alert: AlertDetails;
  /** The errors, newest first. */
  errors: ServerError[];
}

/**
 * The errors a database server's error rule counted (VEY-61): each with when it was read, its number, its severity,
 * and what SQL Server said, so the alert says which errors set it off and not only how many. Shown in both views, in
 * the shared table (ADR 0058).
 *
 * @param props - The alert and its errors.
 * @returns The panel.
 */
export function ServerErrors({ alert, errors }: ServerErrorsProps) {
  const logins = alert.rule === "db-login-failures";
  const name = logins ? "Failures it counted" : "Errors it counted";

  return (
    <section className="glass alert-panel" aria-labelledby="alert-counted">
      <div className="alert-name">
        <h2 id="alert-counted" className="cap">
          {name}
        </h2>
        <HelpTip label={name}>
          What SQL Server&apos;s system_health session recorded and the rule counted, from 15 minutes before the alert
          opened until now or its end, newest first. Times are when Veyra read them, within a minute of when they
          happened. Most of these errors are not in SQL Server&apos;s error log.
        </HelpTip>
      </div>
      <ServerErrorTable alert={alert} errors={errors} />
    </section>
  );
}
