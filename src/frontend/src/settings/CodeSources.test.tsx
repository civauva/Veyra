import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { CodeSource } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { sessionWith, settingsViewerAccess } from "../users/testAccess";
import { inSimple } from "../test/simpleView";
import { CodeSources } from "./CodeSources";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      codeSources: vi.fn(),
      createCodeSource: vi.fn(),
      updateCodeSource: vi.fn(),
      deleteCodeSource: vi.fn(),
    },
  };
});

const shop: CodeSource = {
  id: "c1",
  service: "shop-api",
  provider: "GitHub",
  serverUrl: null,
  repository: "shop/api",
  branch: "main",
  tracePrefix: "D:\\Build\\",
  repositoryFolder: "",
  hasToken: true,
  createdAt: "2026-11-30T09:00:00Z",
  updatedAt: "2026-11-30T09:00:00Z",
};

function show() {
  render(
    <MemoryRouter>
      <CodeSources />
    </MemoryRouter>,
  );
}

describe("CodeSources", () => {
  beforeEach(() => {
    vi.mocked(api.codeSources).mockResolvedValue([shop]);
    vi.mocked(api.createCodeSource).mockImplementation((input) =>
      Promise.resolve({ ...shop, ...input, id: "c2", hasToken: Boolean(input.token) }),
    );
    vi.mocked(api.updateCodeSource).mockResolvedValue(shop);
    vi.mocked(api.deleteCodeSource).mockResolvedValue(undefined);
  });

  it("lists each code source with its repository, branch, and whether a token is kept", async () => {
    show();

    const card = await screen.findByRole("article", { name: "shop-api" });
    expect(card).toHaveTextContent("GitHub · shop/api · main");
    expect(card).toHaveTextContent("Token kept");
  });

  it("says what a code source is for when there is none", async () => {
    vi.mocked(api.codeSources).mockResolvedValue([]);
    show();

    expect(await screen.findByText("No code source yet")).toBeInTheDocument();
  });

  it("adds a code source with its token", async () => {
    vi.mocked(api.codeSources).mockResolvedValue([]);
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "+ Add code source" }));
    const panel = screen.getByRole("dialog", { name: "Add a code source" });
    await user.type(within(panel).getByLabelText(/^Service/), "billing");
    await user.selectOptions(within(panel).getByLabelText(/^Provider/), "AzureDevOps");
    await user.type(within(panel).getByLabelText(/^Repository/), "contoso/Shop/billing");
    await user.type(within(panel).getByLabelText(/^Path prefix in traces/), "/src/");
    await user.type(within(panel).getByLabelText(/^Token/), "pat-123");
    await user.click(within(panel).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(api.createCodeSource).toHaveBeenCalledWith({
        service: "billing",
        provider: "AzureDevOps",
        serverUrl: null,
        repository: "contoso/Shop/billing",
        branch: "main",
        tracePrefix: "/src/",
        repositoryFolder: "",
        token: "pat-123",
      }),
    );
  });

  it("keeps the stored token when changing a code source, unless it is removed", async () => {
    const user = userEvent.setup();
    show();

    await user.click(
      within(await screen.findByRole("article", { name: "shop-api" })).getByRole("button", { name: "Edit" }),
    );
    const panel = screen.getByRole("dialog", { name: "Change shop-api" });
    await user.clear(within(panel).getByLabelText(/^Branch/));
    await user.type(within(panel).getByLabelText(/^Branch/), "develop");
    await user.click(within(panel).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(api.updateCodeSource).toHaveBeenCalledWith(
        "c1",
        expect.objectContaining({ branch: "develop", token: null }),
      ),
    );

    await user.click(
      within(await screen.findByRole("article", { name: "shop-api" })).getByRole("button", { name: "Edit" }),
    );
    const again = screen.getByRole("dialog", { name: "Change shop-api" });
    await user.click(within(again).getByRole("button", { name: "Remove the token" }));
    await user.click(within(again).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(api.updateCodeSource).toHaveBeenLastCalledWith("c1", expect.objectContaining({ token: "" })),
    );
  });

  it("removes a code source after a second click", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "shop-api" });
    await user.click(within(card).getByRole("button", { name: "Remove" }));
    await user.click(within(card).getByRole("button", { name: "Remove shop-api" }));

    await waitFor(() => expect(api.deleteCodeSource).toHaveBeenCalledWith("c1"));
  });

  it("lists them without Add, Edit, or Remove for a person who may only read Settings (ADR 0047)", async () => {
    render(
      <SignedIn session={sessionWith("Editor", settingsViewerAccess)}>
        <MemoryRouter>
          <CodeSources />
        </MemoryRouter>
      </SignedIn>,
    );

    const card = await screen.findByRole("article", { name: "shop-api" });
    expect(within(card).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "+ Add code source" })).not.toBeInTheDocument();
  });
});

describe("CodeSources in Simple (VEY-242)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.codeSources).mockResolvedValue([shop, { ...shop, id: "c2", service: "shop-web" }]);
  });

  it("CodeSources_Simple_SaysHowManyWithAddAndLeavesTheListToAdvanced", async () => {
    const { container } = render(
      <MemoryRouter>
        <CodeSources />
      </MemoryRouter>,
    );

    const card = await screen.findByRole("article", { name: "shop-api" });
    const counts = inSimple(container);

    expect(counts.figures.length).toBeLessThanOrEqual(4);
    expect(counts.charts.length).toBeLessThanOrEqual(1);
    expect(container.querySelector(".monitor-summary")).toHaveTextContent(
      "2 services show their code in stack traces · Show them",
    );
    expect(card.closest(".advanced-only")).not.toBeNull();
    expect(screen.getByRole("button", { name: "+ Add code source" }).closest(".advanced-only")).toBeNull();
  });
});
