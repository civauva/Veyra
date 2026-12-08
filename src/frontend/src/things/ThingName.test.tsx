import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { ThingName } from "./ThingName";
import { forgetDisplayNames } from "./useDisplayNames";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { displayNames: vi.fn() } };
});

const person: Session = {
  id: "1",
  email: "dana@example.com",
  displayName: "Dana Kim",
  role: "Viewer",
  timeZone: "UTC",
  look: { chosen: "console", default: "console", mayChoose: true },
};

beforeEach(() => {
  forgetDisplayNames();
  vi.mocked(api.displayNames).mockResolvedValue({
    items: [{ kind: "host", name: "ip-10-0-4-21", displayName: "Payments host" }],
  });
});

describe("ThingName", () => {
  it("ThingName_WithADisplayName_ShowsItWithTheNameInTelemetryUnderIt", async () => {
    render(
      <SignedIn session={person}>
        <ThingName kind="host" name="ip-10-0-4-21" />
      </SignedIn>,
    );

    expect(await screen.findByText("Payments host")).toBeInTheDocument();
    expect(screen.getByText("ip-10-0-4-21")).toHaveClass("thing-name-telemetry");
  });

  it("ThingName_NamedInAnotherCase_StillShowsTheDisplayName", async () => {
    render(
      <SignedIn session={person}>
        <ThingName kind="host" name="IP-10-0-4-21" />
      </SignedIn>,
    );

    expect(await screen.findByText("Payments host")).toBeInTheDocument();
  });

  it("ThingName_InADrawing_PutsTheNameInTelemetryInTheTitle", async () => {
    render(
      <SignedIn session={person}>
        <ThingName kind="host" name="ip-10-0-4-21" telemetry="title" />
      </SignedIn>,
    );

    expect(await screen.findByText("Payments host")).toHaveAttribute("title", "ip-10-0-4-21");
  });

  it("ThingName_WithoutOne_ShowsWhatItWasCalled", async () => {
    render(
      <SignedIn session={person}>
        <ThingName kind="host" name="web-01">
          web-01 (Linux)
        </ThingName>
      </SignedIn>,
    );

    expect(await screen.findByText("web-01 (Linux)")).toBeInTheDocument();
  });
});
