import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { hiddenMarker, isHidden } from "./hidden";
import { AttributesHiddenNote, HiddenValue, SensitiveText } from "./HiddenValue";

describe("HiddenValue", () => {
  it("isHidden_TheMarkerOnly_IsHidden", () => {
    expect(isHidden(hiddenMarker)).toBe(true);
    expect(isHidden("SELECT 1")).toBe(false);
    expect(isHidden(null)).toBe(false);
    expect(isHidden(undefined)).toBe(false);
  });

  it("HiddenValue_Rendered_ReadsTheWordsWithADecorativeLock", () => {
    const { container } = render(<HiddenValue className="extra" />);

    const value = screen.getByText(hiddenMarker);
    expect(value).toHaveClass("hidden-value", "extra");
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("SensitiveText_TheMarker_DrawsItAsHidden", () => {
    render(<SensitiveText value={hiddenMarker}>never shown</SensitiveText>);

    expect(screen.getByText(hiddenMarker)).toHaveClass("hidden-value");
    expect(screen.queryByText("never shown")).not.toBeInTheDocument();
  });

  it("SensitiveText_AShownValue_DrawsItOrWhatItIsGiven", () => {
    const { rerender } = render(<SensitiveText value="SELECT 1" />);
    expect(screen.getByText("SELECT 1")).not.toHaveClass("hidden-value");

    rerender(
      <SensitiveText value="SELECT 1">
        <code>SELECT 1;</code>
      </SensitiveText>,
    );
    expect(screen.getByText("SELECT 1;").tagName).toBe("CODE");
  });

  it("AttributesHiddenNote_Rendered_SaysRequestDetailsAreHidden", () => {
    render(<AttributesHiddenNote />);

    expect(screen.getByText("Request details are hidden for your teams.")).toHaveClass("hidden-note");
  });
});
