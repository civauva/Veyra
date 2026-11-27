import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FixSteps } from "./FixSteps";

describe("FixSteps", () => {
  it("FixSteps_StepWithAScript_NumbersEachStepAndKeepsTheScriptUnderItsSentence", () => {
    render(
      <FixSteps
        steps={[
          { text: "Check max server memory.", script: "EXEC sys.sp_configure N'max server memory (MB)';" },
          { text: "Give the machine more memory.", script: null },
        ]}
      />,
    );

    const [first, second] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent(/^1Check max server memory\./);
    expect(within(first as HTMLElement).getByRole("button", { name: "Copy: Check max server memory." })).toBeVisible();
    expect(second).toHaveTextContent("2Give the machine more memory.");
    expect(within(second as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
  });
});
