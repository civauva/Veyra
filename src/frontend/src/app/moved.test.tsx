import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { Moved, movedRoutes } from "./moved";

/** Says where the router ended up. */
function Where() {
  const location = useLocation();

  return <p>{`${location.pathname}${location.search}${location.hash}`}</p>;
}

function openAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        {movedRoutes.map((moved) => (
          <Route key={moved.from} path={moved.from} element={<Moved to={moved.to} />} />
        ))}
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("moved addresses", () => {
  it.each([
    ["/metrics/services/Orders.API?range=24h", "/services/Orders.API?range=24h"],
    ["/metrics/hosts/web-01#container-shop", "/hosts/web-01#container-shop"],
    ["/metrics/databases/microsoft.sql_server/sql-01", "/databases/microsoft.sql_server/sql-01"],
    [
      "/metrics/databases/microsoft.sql_server/sql-01?tab=backups&range=7d",
      "/databases/microsoft.sql_server/sql-01/backups?range=7d",
    ],
    ["/metrics/databases/microsoft.sql_server/sql-01?tab=overview", "/databases/microsoft.sql_server/sql-01"],
    ["/metrics/databases/postgresql/db/queries/abc", "/databases/postgresql/db/queries/abc"],
    ["/resources/services?health=warning", "/services?health=warning"],
    ["/resources/hosts?kind=container", "/containers"],
    ["/resources/hosts", "/hosts"],
    ["/resources/databases", "/databases"],
    ["/uptime?q=shop", "/checks?q=shop"],
    ["/uptime/0195a", "/checks/0195a"],
  ])("Moved_OldAddress_%s_LeadsToTheNewOne", async (from, to) => {
    openAt(from);

    expect(await screen.findByText(to)).toBeInTheDocument();
  });
});
