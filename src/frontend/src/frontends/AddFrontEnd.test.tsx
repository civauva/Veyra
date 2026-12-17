import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { BrowserApp, FrontEnd } from "../api/types";
import { AddFrontEnd } from "./AddFrontEnd";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { createBrowserApp: vi.fn(), updateBrowserApp: vi.fn(), frontEnds: vi.fn() } };
});

const secret = "vbk_Xq3T9mPa2LwR8cVn4KjD6sYe1HbZ0uFo";

const app: BrowserApp = {
  id: "f1",
  name: "VP@Malac",
  service: "vp-malac",
  environment: "Development",
  origins: [],
  visitorRecordsPerMinute: 600,
  appRecordsPerMinute: 20_000,
  displayPrefix: "vbk_Xq3T9mPa",
  createdAt: "2026-12-17T09:00:00Z",
  keyReplacedAt: null,
  lastUsedAt: null,
  lastHour: { taken: 0, refusedByOrigin: 0, refusedByLimit: 0 },
  allowLocalDevelopment: true,
};

const never = { takenAt: null, takenOrigin: null, refusedAt: null, refusedOrigin: null };

const listed: FrontEnd = {
  id: "f1",
  name: "VP@Malac",
  service: "vp-malac",
  environment: "Development",
  origins: [],
  allowLocalDevelopment: true,
  lastHour: { taken: 0, refusedByOrigin: 0, refusedByLimit: 0 },
  seen: never,
};

function show() {
  const onClose = vi.fn();
  const onAdded = vi.fn();
  render(
    <MemoryRouter>
      <AddFrontEnd onClose={onClose} onAdded={onAdded} />
    </MemoryRouter>,
  );

  return { onClose, onAdded };
}

async function addOnMyMachine() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
  await user.type(screen.getByRole("textbox", { name: /^Name/ }), "VP@Malac");
  await user.click(screen.getByRole("radio", { name: "On my machine" }));
  await user.click(screen.getByRole("button", { name: "Add and connect" }));

  return user;
}

describe("AddFrontEnd", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.createBrowserApp).mockResolvedValue({ app, secret });
    vi.mocked(api.updateBrowserApp).mockResolvedValue(app);
    vi.mocked(api.frontEnds).mockResolvedValue([listed]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("adds a front end on this machine with its service from the name and the usual limits", async () => {
    const { onAdded } = show();

    expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveFocus();
    await addOnMyMachine();

    expect(api.createBrowserApp).toHaveBeenCalledWith({
      name: "VP@Malac",
      service: "vp-malac",
      environment: "Development",
      origins: [],
      visitorRecordsPerMinute: 600,
      appRecordsPerMinute: 20_000,
      traceRatePercent: null,
      allowLocalDevelopment: true,
    });
    expect(onAdded).toHaveBeenCalled();
  });

  it("asks a website's address, in production", async () => {
    show();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });

    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "Shop web app");
    await user.type(screen.getByRole("textbox", { name: /Its address/ }), "https://shop.example.com");
    await user.click(screen.getByRole("button", { name: "Add and connect" }));

    expect(api.createBrowserApp).toHaveBeenCalledWith(
      expect.objectContaining({
        service: "shop-web-app",
        environment: "production",
        origins: ["https://shop.example.com"],
        allowLocalDevelopment: false,
      }),
    );
  });

  it("shows the address and the key with a snippet per framework, and waits for the first page", async () => {
    show();
    await addOnMyMachine();

    expect(await screen.findByLabelText("Address and key")).toHaveTextContent(secret);
    expect(screen.getByLabelText("Address and key")).toHaveTextContent(window.location.origin);
    expect(screen.getByLabelText("Setup for Blazor")).toHaveTextContent('"Key": "' + secret);
    await userEvent.click(screen.getByRole("tab", { name: "React" }));
    expect(screen.getByLabelText("Setup for React")).toHaveTextContent(`VITE_VEYRA_KEY=${secret}`);
    expect(screen.getByText("Waiting for the first page…")).toBeInTheDocument();
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Connect");
  });

  it("turns green when the first page arrives, and opens the front end", async () => {
    show();
    await addOnMyMachine();
    await screen.findByText("Waiting for the first page…");

    vi.mocked(api.frontEnds).mockResolvedValue([
      { ...listed, seen: { ...never, takenAt: "2026-12-17T09:01:00Z", takenOrigin: "https://localhost:7074" } },
    ]);
    await act(() => vi.advanceTimersByTimeAsync(3_100));

    expect(await screen.findByText("Connected: its first page arrived")).toBeInTheDocument();
    expect(screen.getByText(/From https:\/\/localhost:7074/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open VP@Malac" })).toHaveAttribute("href", "/services/vp-malac");
  });

  it("names a refused site and allows it with one click", async () => {
    show();
    await addOnMyMachine();
    vi.mocked(api.frontEnds).mockResolvedValue([
      {
        ...listed,
        seen: { ...never, refusedAt: "2026-12-17T09:01:00Z", refusedOrigin: "https://app-test.malac.local" },
      },
    ]);
    await act(() => vi.advanceTimersByTimeAsync(3_100));

    expect(await screen.findByText("A page from https://app-test.malac.local was refused")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Allow app-test.malac.local" }));

    expect(api.updateBrowserApp).toHaveBeenCalledWith(
      "f1",
      expect.objectContaining({ origins: ["https://app-test.malac.local"], allowLocalDevelopment: true }),
    );
  });
});
