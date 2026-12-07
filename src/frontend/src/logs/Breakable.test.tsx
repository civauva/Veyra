import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Breakable } from "./Breakable";

describe("Breakable", () => {
  it("Breakable_DottedName_MayBreakAfterEachDotAndSlashButNotInsideAWord", () => {
    const { container } = render(<Breakable text="VPower2.API.Controllers/Jobs" />);

    expect(container.textContent).toBe("VPower2.API.Controllers/Jobs");
    expect(container.innerHTML).toBe("VPower2.<wbr>API.<wbr>Controllers/<wbr>Jobs");
  });

  it("Breakable_PlainWord_IsLeftAsItIs", () => {
    const { container } = render(<Breakable text="declined" />);

    expect(container.innerHTML).toBe("declined");
  });
});
