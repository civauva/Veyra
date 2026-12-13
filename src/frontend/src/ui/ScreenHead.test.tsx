import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ScreenHead } from "./ScreenHead";

describe("ScreenHead", () => {
  it("ScreenHead_Parts_NameWithBadgesOneSentenceAndActions", () => {
    render(
      <ScreenHead
        title="Uptime checks"
        beside={<span>1 down</span>}
        sentence="Tests Veyra runs from outside."
        actions={<button type="button">Add a check</button>}
        part="state"
      />,
    );

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Uptime checks1 down");
    expect(screen.getByText("Tests Veyra runs from outside.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add a check" }).closest(".screen-head-actions")).not.toBeNull();
    expect(heading.closest("header")).toHaveAttribute("data-assistant-part", "state");
  });

  it("ScreenHead_OnlyAName_DrawsNoSentenceOrActions", () => {
    const { container } = render(<ScreenHead title="Audit trail" />);

    expect(container.querySelector("p")).toBeNull();
    expect(container.querySelector(".screen-head-actions")).toBeNull();
  });
});
