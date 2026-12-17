import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { BrowserApp } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { sessionWith, settingsViewerAccess } from "../users/testAccess";
import { inSimple } from "../test/simpleView";
import { BrowserApps } from "./BrowserApps";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      browserApps: vi.fn(),
      createBrowserApp: vi.fn(),
      updateBrowserApp: vi.fn(),
      replaceBrowserAppKey: vi.fn(),
      deleteBrowserApp: vi.fn(),
    },
  };
});

const shop: BrowserApp = {
  id: "b1",
  name: "Shop web app",
  service: "shop-web",
  environment: "production",
  origins: ["https://shop.example.com"],
  visitorRecordsPerMinute: 600,
  appRecordsPerMinute: 20_000,
  displayPrefix: "vbk_AbCdEfGh",
  createdAt: "2026-11-30T09:00:00Z",
  keyReplacedAt: null,
  lastUsedAt: null,
  lastHour: { taken: 1_250, refusedByOrigin: 0, refusedByLimit: 0 },
};

const secret = "vbk_AbCdEfGh0123456789012345678901234567890123";

function show() {
  render(
    <MemoryRouter>
      <BrowserApps />
    </MemoryRouter>,
  );
}

describe("BrowserApps", () => {
  beforeEach(() => {
    vi.mocked(api.browserApps).mockResolvedValue([shop]);
    vi.mocked(api.createBrowserApp).mockImplementation((input) =>
      Promise.resolve({ app: { ...shop, ...input, id: "b2" }, secret }),
    );
    vi.mocked(api.updateBrowserApp).mockResolvedValue(shop);
    vi.mocked(api.replaceBrowserAppKey).mockResolvedValue({ app: shop, secret });
    vi.mocked(api.deleteBrowserApp).mockResolvedValue(undefined);
  });

  it("lists each app with its service, key, sites, limits, and last hour", async () => {
    show();

    const card = await screen.findByRole("article", { name: "Shop web app" });
    expect(card).toHaveTextContent("shop-web · production · key vbk_AbCdEfGh… · https://shop.example.com");
    expect(card).toHaveTextContent("600 records a minute per visitor · 20,000 for the app");
    expect(card).toHaveTextContent("Last hour: 1,250 taken");
    expect(within(card).getByRole("link", { name: "shop-web" })).toHaveAttribute("href", "/services/shop-web");
  });

  it("says what was refused, by site and by limit, when anything was", async () => {
    vi.mocked(api.browserApps).mockResolvedValue([
      { ...shop, lastHour: { taken: 10, refusedByOrigin: 3, refusedByLimit: 40 } },
    ]);
    show();

    const card = await screen.findByRole("article", { name: "Shop web app" });
    expect(card).toHaveTextContent("3 refused by site · 40 over the limit");
  });

  it("says what a browser app is for when there is none", async () => {
    vi.mocked(api.browserApps).mockResolvedValue([]);
    show();

    expect(await screen.findByText("No browser app yet")).toBeInTheDocument();
  });

  it("adds an app with its sites and limits, then shows its key once", async () => {
    vi.mocked(api.browserApps).mockResolvedValue([]);
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "+ Add browser app" }));
    const panel = screen.getByRole("dialog", { name: "Add a browser app" });
    expect(within(panel).getByText(/Query strings and fragments of URLs/)).toBeInTheDocument();
    await user.type(within(panel).getByLabelText(/^Name/), "Fleet");
    await user.type(within(panel).getByLabelText(/^Service/), "fleet-web");
    await user.type(within(panel).getByLabelText(/^Sites/), "https://fleet.example.com\nhttps://staging.example.com");
    await user.clear(within(panel).getByLabelText(/^Per visitor/));
    await user.type(within(panel).getByLabelText(/^Per visitor/), "100");
    await user.click(within(panel).getByRole("button", { name: "Add and show the key" }));

    expect(api.createBrowserApp).toHaveBeenCalledWith({
      name: "Fleet",
      service: "fleet-web",
      environment: "production",
      origins: ["https://fleet.example.com", "https://staging.example.com"],
      visitorRecordsPerMinute: 100,
      appRecordsPerMinute: 20_000,
      traceRatePercent: null,
      allowLocalDevelopment: false,
    });
    const key = await screen.findByRole("region", { name: "The key of Fleet" });
    expect(within(key).getByLabelText("Send key and setup")).toHaveTextContent(`Key: ${secret}`);

    await user.click(within(key).getByRole("button", { name: "I copied it" }));

    expect(screen.queryByText(secret, { exact: false })).not.toBeInTheDocument();
  });

  it("adds an app for local development without a site", async () => {
    // ADR 0087: any port of localhost, 127.0.0.1, and [::1], by one switch.
    vi.mocked(api.browserApps).mockResolvedValue([]);
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "+ Add browser app" }));
    const panel = screen.getByRole("dialog", { name: "Add a browser app" });
    await user.type(within(panel).getByLabelText(/^Name/), "Fleet on my machine");
    await user.type(within(panel).getByLabelText(/^Service/), "fleet-web");
    await user.click(within(panel).getByRole("checkbox", { name: /Local development/ }));
    expect(within(panel).getByLabelText(/^Sites/)).not.toBeRequired();
    await user.click(within(panel).getByRole("button", { name: "Add and show the key" }));

    expect(api.createBrowserApp).toHaveBeenCalledWith(
      expect.objectContaining({ origins: [], allowLocalDevelopment: true }),
    );
  });

  it("shows the server's reason when an app cannot be saved", async () => {
    vi.mocked(api.createBrowserApp).mockRejectedValue(new Error("https://x/y is not a site"));
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "+ Add browser app" }));
    const panel = screen.getByRole("dialog", { name: "Add a browser app" });
    await user.type(within(panel).getByLabelText(/^Name/), "X");
    await user.type(within(panel).getByLabelText(/^Service/), "x");
    await user.type(within(panel).getByLabelText(/^Sites/), "https://x/y");
    await user.click(within(panel).getByRole("button", { name: "Add and show the key" }));

    expect(await within(panel).findByRole("alert")).toHaveTextContent("https://x/y is not a site");
  });

  it("replaces a key only after it is confirmed, and shows the new one", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Shop web app" });
    await user.click(within(card).getByRole("button", { name: "New key" }));
    expect(api.replaceBrowserAppKey).not.toHaveBeenCalled();
    await user.click(within(card).getByRole("button", { name: "Replace the key of Shop web app" }));

    expect(api.replaceBrowserAppKey).toHaveBeenCalledWith("b1");
    expect(await screen.findByRole("region", { name: "The key of Shop web app" })).toBeInTheDocument();
  });

  it("removes an app only after it is confirmed", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Shop web app" });
    await user.click(within(card).getByRole("button", { name: "Remove" }));
    await user.click(within(card).getByRole("button", { name: "Remove Shop web app" }));

    expect(api.deleteBrowserApp).toHaveBeenCalledWith("b1");
  });

  it("changes an app with its current values filled in", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Shop web app" });
    await user.click(within(card).getByRole("button", { name: "Edit" }));
    const panel = screen.getByRole("dialog", { name: "Change Shop web app" });
    expect(within(panel).getByLabelText(/^Sites/)).toHaveValue("https://shop.example.com");
    await user.click(within(panel).getByRole("button", { name: "Save" }));

    expect(api.updateBrowserApp).toHaveBeenCalledWith("b1", expect.objectContaining({ service: "shop-web" }));
  });

  it("BrowserApps_Row_SaysTheShareOfClicksTraced", async () => {
    vi.mocked(api.browserApps).mockResolvedValue([
      shop,
      { ...shop, id: "b2", name: "Admin web app", traceRatePercent: 2.5 },
      { ...shop, id: "b3", name: "Quiet web app", traceRatePercent: 0 },
    ]);
    show();

    expect(await screen.findByRole("article", { name: "Shop web app" })).toHaveTextContent(
      "clicks traced: adjusts itself, about 30 per action an hour",
    );
    expect(screen.getByRole("article", { name: "Admin web app" })).toHaveTextContent("clicks traced: 2.5%, fixed");
    expect(screen.getByRole("article", { name: "Quiet web app" })).toHaveTextContent(
      "clicks traced: only slow and failed ones",
    );
  });

  it("BrowserApps_FixedShare_SendsItsPercentWithDecimals", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Shop web app" });
    await user.click(within(card).getByRole("button", { name: "Edit" }));
    const panel = screen.getByRole("dialog", { name: "Change Shop web app" });
    expect(within(panel).getByRole("radio", { name: "Adjusts itself (recommended)" })).toBeChecked();
    expect(within(panel).getByText(/About 30 traces per action per hour/)).toBeInTheDocument();
    await user.click(within(panel).getByRole("radio", { name: "A fixed share" }));
    await user.clear(within(panel).getByLabelText(/^Percent of clicks/));
    await user.type(within(panel).getByLabelText(/^Percent of clicks/), "2.5");
    await user.click(within(panel).getByRole("button", { name: "Save" }));

    expect(api.updateBrowserApp).toHaveBeenCalledWith("b1", expect.objectContaining({ traceRatePercent: 2.5 }));
  });

  it("BrowserApps_FixedShareOfZero_KeepsItFilledInAndSendsIt", async () => {
    vi.mocked(api.browserApps).mockResolvedValue([{ ...shop, traceRatePercent: 0 }]);
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Shop web app" });
    await user.click(within(card).getByRole("button", { name: "Edit" }));
    const panel = screen.getByRole("dialog", { name: "Change Shop web app" });
    expect(within(panel).getByRole("radio", { name: "A fixed share" })).toBeChecked();
    expect(within(panel).getByLabelText(/^Percent of clicks/)).toHaveValue(0);
    await user.click(within(panel).getByRole("button", { name: "Save" }));

    expect(api.updateBrowserApp).toHaveBeenCalledWith("b1", expect.objectContaining({ traceRatePercent: 0 }));
  });

  it("BrowserApps_ShareOver100_SaysWhyAndSendsNothing", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Shop web app" });
    await user.click(within(card).getByRole("button", { name: "Edit" }));
    const panel = screen.getByRole("dialog", { name: "Change Shop web app" });
    await user.click(within(panel).getByRole("radio", { name: "A fixed share" }));
    await user.clear(within(panel).getByLabelText(/^Percent of clicks/));
    await user.type(within(panel).getByLabelText(/^Percent of clicks/), "150");
    await user.click(within(panel).getByRole("button", { name: "Save" }));

    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "The share of clicks traced must be between 0 and 100 percent.",
    );
    expect(api.updateBrowserApp).not.toHaveBeenCalled();
  });

  it("lists them without Add, Edit, or Remove for a person who may only read Settings (ADR 0047)", async () => {
    render(
      <SignedIn session={sessionWith("Editor", settingsViewerAccess)}>
        <MemoryRouter>
          <BrowserApps />
        </MemoryRouter>
      </SignedIn>,
    );

    const card = await screen.findByRole("article", { name: "Shop web app" });
    expect(within(card).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "New key" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Remove" })).toBeNull();
    // The question mark of its last hour still explains it.
    expect(within(card).getByRole("button", { name: /Last hour/ })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "+ Add browser app" })).not.toBeInTheDocument();
  });
});

describe("BrowserApps in Simple (VEY-242)", () => {
  /** Whether a part shows in Simple: it sits under no Advanced-only part. */
  const inSimpleView = (part: HTMLElement) => part.closest(".advanced-only") === null;

  const refused: BrowserApp = {
    ...shop,
    id: "b2",
    name: "Admin web app",
    service: "admin-web",
    lastHour: { taken: 40, refusedByOrigin: 12, refusedByLimit: 0 },
  };

  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.browserApps).mockResolvedValue([shop, refused]);
  });

  it("BrowserApps_Simple_SaysHowManyHadRefusedAndOffersTheListInAdvanced", async () => {
    const { container } = render(
      <MemoryRouter>
        <BrowserApps />
      </MemoryRouter>,
    );

    const admin = await screen.findByRole("article", { name: "Admin web app" });
    const counts = inSimple(container);

    expect(counts.figures.length).toBeLessThanOrEqual(4);
    expect(counts.charts.length).toBeLessThanOrEqual(1);
    expect(container.querySelector(".monitor-summary")).toHaveTextContent(
      "2 browser apps · 1 had requests refused in the last hour · Show them",
    );
    // The list is Advanced; Simple counts, so no row is hidden in the browser by its figures (VEY-242).
    expect(inSimpleView(admin)).toBe(false);
    expect(inSimpleView(screen.getByRole("article", { name: "Shop web app" }))).toBe(false);
    expect(inSimpleView(screen.getByRole("button", { name: "+ Add browser app" }))).toBe(true);
  });
});
