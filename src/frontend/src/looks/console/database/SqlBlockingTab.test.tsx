import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { serverOverview } from "../../../metrics/database/testServerOverview";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { SqlBlockingTab } from "./SqlBlockingTab";
import { renderArea, testServerPath } from "./testRender";

/** Renders the Blocking area with the fixtures, in a view. */
function renderBlocking(view: "simple" | "advanced", query = "range=7d") {
  localStorage.setItem("veyra.view", view);

  return renderArea(<SqlBlockingTab overview={serverOverview} />, `${testServerPath}/blocking?${query}`);
}

afterEach(() => {
  localStorage.removeItem("veyra.view");
});

describe("SqlBlockingTab", () => {
  it("SqlBlockingTab_Fixtures_LeadsFromEveryMark", () => {
    const { container } = renderBlocking("advanced");

    expectNoDeadMarks(container);
  });

  it("SqlBlockingTab_HeadBlockerInAdvanced_OpensItsTreeFromTheAddress", () => {
    renderBlocking("advanced");

    const chains = screen.getByRole("region", { name: "Active blocking sessions" });

    expect(screen.getByRole("region", { name: "Session 64" })).toHaveTextContent("UPDATE dbo.Orders");

    act(() => {
      within(chains).getByRole("link", { name: "115" }).click();
    });

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(
      `${testServerPath}/blocking?range=7d&chain=115`,
    );
    expect(screen.getByRole("region", { name: "Session 115" })).toHaveTextContent("DELETE FROM dbo.OrderItems");
  });

  it("SqlBlockingTab_ChainInTheAddress_OpensThatTree", () => {
    renderBlocking("advanced", "range=7d&chain=115");

    expect(screen.getByRole("region", { name: "Session 115" })).toBeInTheDocument();
  });

  it("SqlBlockingTab_HeadBlockerInSimple_OpensLive", () => {
    const { container } = renderBlocking("simple");

    const chains = screen.getByRole("region", { name: "Active blocking sessions" });

    expect(within(chains).getByRole("link", { name: "64" })).toHaveAttribute("href", `${testServerPath}/live?range=7d`);
    expectNoDeadMarks(container);
  });

  it("SqlBlockingTab_Waits_HaveTheirOwnArea", () => {
    renderBlocking("advanced");

    expect(screen.queryByRole("region", { name: /^Waits/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Total wait time" })).toHaveAttribute(
      "href",
      `${testServerPath}/waits?range=7d`,
    );
  });

  it("SqlBlockingTab_BlockedMoment_OpensLiveAtThatMoment", () => {
    renderBlocking("advanced");

    const chart = screen.getByRole("application", { name: /^Blocked sessions/ });

    fireEvent.keyDown(chart, { key: "Home" });
    fireEvent.keyDown(chart, { key: "Enter" });

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent(
      `${testServerPath}/live?at=${encodeURIComponent(serverOverview.from)}&range=7d`,
    );
  });

  it("SqlBlockingTab_DeadlocksInSimple_LeadToHowToFixThem_NotToAnAdvancedPart", () => {
    // Console shows the deadlocks' list only in Advanced, so Simple's figure leads to the rule's fix.
    renderBlocking("simple");

    expect(screen.getByRole("link", { name: "Deadlocks" })).toHaveAttribute(
      "href",
      "/alerts/rules/db-deadlocks?kind=database&name=microsoft.sql_server+sql-prod-01#fix",
    );
  });

  it("SqlBlockingTab_ChainGone_SaysSo_InsteadOfShowingAnother", () => {
    renderBlocking("advanced", "range=7d&chain=999");

    const tree = screen.getByRole("region", { name: "Blocking tree" });

    expect(tree).toHaveTextContent("Session 999 no longer heads a chain in the latest live read.");
    expect(screen.queryByRole("region", { name: "Session 64" })).not.toBeInTheDocument();
    expect(within(tree).getByRole("link", { name: "Show session 64" })).toHaveAttribute(
      "href",
      `${testServerPath}/blocking?range=7d&chain=64`,
    );
  });
});
