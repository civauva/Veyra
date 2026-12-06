import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { deadMarks, expectNoDeadMarks } from "./deadMarks";
import { Mark } from "./marks";

describe("expectNoDeadMarks", () => {
  it("expectNoDeadMarks_MarksThatLeadOrStayPlain_Passes", () => {
    const { container } = render(
      <MemoryRouter>
        <div data-instrument="test">
          <Mark kind="dot" lead={{ href: "/traces/a", says: "Click to open the trace" }} label="A trace">
            a
          </Mark>
          <Mark kind="dot" lead={{ onOpen: () => undefined, says: "Click to show it" }} label="B">
            b
          </Mark>
          <Mark kind="dot" lead={null}>
            c
          </Mark>
          <button type="button" data-control="">
            Reset
          </button>
        </div>
      </MemoryRouter>,
    );

    expect(() => expectNoDeadMarks(container)).not.toThrow();
  });

  it("expectNoDeadMarks_FocusableMarkThatLeadsNowhere_Fails", () => {
    const { container } = render(
      <div data-instrument="test">
        <span data-mark="cell" data-lead="none" tabIndex={-1}>
          9
        </span>
      </div>,
    );

    expect(() => expectNoDeadMarks(container)).toThrow(/cell mark "9" can be focused or clicked but leads nowhere/);
  });

  it("expectNoDeadMarks_LinkWithoutAddressOrNamelessMark_Fails", () => {
    const { container } = render(
      <div data-instrument="test">
        <a data-mark="row" data-lead="href" href="#">
          Row
        </a>
        <button type="button" data-mark="bar" data-lead="action" />
      </div>,
    );

    const problems = deadMarks(container);

    expect(problems).toContain('row mark "Row" is a link without an address');
    expect(problems).toContain("bar mark has no name");
  });

  it("expectNoDeadMarks_ClickableThatIsNeitherMarkNorControl_Fails", () => {
    const { container } = render(
      <div data-instrument="test">
        <button type="button">Stray</button>
      </div>,
    );

    expect(() => expectNoDeadMarks(container)).toThrow(/is not a mark or a control/);
  });

  it("expectNoDeadMarks_NoInstrument_Fails", () => {
    const { container } = render(<p>Nothing</p>);

    expect(() => expectNoDeadMarks(container)).toThrow(/No instrument was drawn/);
  });
});
