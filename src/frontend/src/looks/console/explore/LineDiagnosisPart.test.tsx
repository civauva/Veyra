import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import type { LineDiagnosis } from "../../../api/types";
import { deadlockInsight } from "../../../logs/testLines";
import { LineDiagnosisPart } from "./LineDiagnosisPart";

/** The deadlock victim's diagnosis, with the deadlock its SQL Server recorded. */
const victim = deadlockInsight.diagnosis as LineDiagnosis;

/** Renders the part for a diagnosis in Simple, inside a router for its links. */
function renderPart(diagnosis: LineDiagnosis) {
  render(
    <MemoryRouter initialEntries={["/explore/logs"]}>
      <LineDiagnosisPart diagnosis={diagnosis} id={1} advanced={false} />
    </MemoryRouter>,
  );
}

describe("LineDiagnosisPart", () => {
  it("LineDiagnosisPart_DeadlockVictimWithItsDeadlock_LeadsToWhatADeadlockIsOnItsServer", () => {
    renderPart(victim);

    expect(screen.getByRole("link", { name: "Open the deadlock →" })).toBeVisible();
    expect(screen.getByRole("link", { name: "What a deadlock is →" })).toHaveAttribute(
      "href",
      "/alerts/rules/db-deadlocks?kind=database&name=microsoft.sql_server+VPOWER-SQL",
    );
  });

  it("LineDiagnosisPart_PostgresDeadlockWithoutItsDeadlock_LeadsToWhatADeadlockIs", () => {
    renderPart({ ...victim, id: "postgres-deadlock", session: null, deadlock: null });

    expect(screen.queryByRole("link", { name: "Open the deadlock →" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "What a deadlock is →" })).toHaveAttribute(
      "href",
      "/alerts/rules/db-deadlocks",
    );
  });

  it("LineDiagnosisPart_ErrorThatIsNoDeadlock_HasNoDeadlockLinks", () => {
    renderPart({ ...victim, id: "sqlserver-lock-timeout", session: null, deadlock: null });

    expect(screen.queryByRole("link", { name: /deadlock/ })).not.toBeInTheDocument();
  });
});
