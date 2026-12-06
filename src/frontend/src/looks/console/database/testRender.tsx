import { render, type RenderResult } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

/** The server of the fixtures, as its address names it. */
export const testServerPath = "/databases/microsoft.sql_server/sql-prod-01";

/** The address the router is at, so a test sees where a mark led. */
function Address() {
  const location = useLocation();

  return <output aria-label="Address">{`${location.pathname}${location.search}${location.hash}`}</output>;
}

/**
 * Renders one of Console's SQL Server areas as the screen does, under the server's route, with the address beside it.
 *
 * @param element - The area.
 * @param at - The address to start at, under the server; its Now with the last 7 days when left out.
 * @returns What render returns.
 */
export function renderArea(element: ReactElement, at: string = `${testServerPath}?range=7d`): RenderResult {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/databases/:engine/:server/:area?" element={element} />
      </Routes>
      <Address />
    </MemoryRouter>,
  );
}
