import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { serverOverview } from "../../../metrics/database/testServerOverview";
import { inSimple } from "../../../test/simpleView";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { SqlStorageTab } from "./SqlStorageTab";
import { renderArea, testServerPath } from "./testRender";

/** Renders the Storage area with the fixtures. */
function renderStorage() {
  return renderArea(
    <SqlStorageTab overview={serverOverview} block="microsoft.sql_server sql-prod-01" />,
    `${testServerPath}/storage?range=7d`,
  );
}

describe("SqlStorageTab", () => {
  it("SqlStorageTab_Fixtures_LeadsFromEveryMark", () => {
    const { container } = renderStorage();

    expectNoDeadMarks(container);
  });

  it("SqlStorageTab_VolumeRunningOut_LeadsToHowToFixIt", () => {
    renderStorage();

    const volumes = screen.getByRole("region", { name: "Volume capacity" });

    expect(
      within(volumes)
        .getByRole("link", { name: /^D:: 89% used/ })
        .getAttribute("href"),
    ).toMatch(/^\/alerts\/rules\/db-volume-space.*#fix$/);
    expect(volumes).toHaveTextContent("11% free");
    // A volume with room to spare stands for nothing more: it is drawn, but it is no link.
    expect(within(volumes).queryByRole("link", { name: /^E:/ })).not.toBeInTheDocument();
    expect(volumes).toHaveTextContent("29% used");
  });

  it("SqlStorageTab_Simple_KeepsTheLargestDatabasesToAdvanced", () => {
    const { container } = renderArea(
      <div data-view="simple">
        <SqlStorageTab overview={serverOverview} block="microsoft.sql_server sql-prod-01" />
      </div>,
      `${testServerPath}/storage?range=7d`,
    );
    const simple = inSimple(container);

    expect(simple.figures.length).toBeLessThanOrEqual(4);
    expect(simple.charts.length).toBeLessThanOrEqual(1);
    expect(screen.getByRole("region", { name: "Largest databases" })).toHaveClass("advanced-only");
    expect(screen.getByRole("region", { name: "Volume capacity" }).closest(".advanced-only")).toBeNull();
  });

  it("SqlStorageTab_LargestDatabase_OpensItsDetails", () => {
    renderStorage();

    const largest = screen.getByRole("region", { name: "Largest databases" });

    expect(within(largest).getByRole("link", { name: /SalesDB/ })).toHaveAttribute(
      "href",
      `${testServerPath}/storage?range=7d#database-detail-SalesDB`,
    );
  });
});
