import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setDisplayZone } from "../time/zone";
import { api, ApiError, followPath, resetAntiforgeryForTests } from "./client";

/** Replaces fetch with a queue of canned responses and records every call. */
function mockFetch(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();

  for (const response of responses) {
    fetchMock.mockResolvedValueOnce(response);
  }

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
}

/** The request options of one recorded fetch call. */
function initOf(fetchMock: ReturnType<typeof mockFetch>, index: number): RequestInit | undefined {
  const call = fetchMock.mock.calls[index];

  if (!call) {
    throw new Error(`fetch was called fewer than ${index + 1} times.`);
  }

  return call[1];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const session = { id: "1", email: "ana@example.com", displayName: "Ana", role: "Admin" };

beforeEach(() => resetAntiforgeryForTests());

afterEach(() => vi.unstubAllGlobals());

describe("api.signIn", () => {
  it("signs in, then fetches the antiforgery token that later writes carry", async () => {
    const fetchMock = mockFetch(json(session), json({ token: "af-1" }), new Response(null, { status: 204 }));

    await api.signIn("ana@example.com", "secret secret");
    await api.revokeKey("key-1");

    expect(new Headers(initOf(fetchMock, 2)?.headers).get("X-Veyra-Antiforgery")).toBe("af-1");
  });

  it("returns the next step without a session when a second factor follows", async () => {
    const fetchMock = mockFetch(json({ next: "code" }, 202));

    const step = await api.signIn("ana@example.com", "secret secret");

    expect(step).toEqual({ next: "code" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fetches the antiforgery token once the code step started the session", async () => {
    const fetchMock = mockFetch(json(session), json({ token: "af-2" }));

    const signedIn = await api.signInWithCode("482 093");

    expect(signedIn).toEqual(session);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(initOf(fetchMock, 0)?.body))).toEqual({ code: "482 093" });
  });

  it("throws an ApiError with the problem title when the API refuses", async () => {
    mockFetch(json({ title: "The email or password is wrong." }, 401));

    await expect(api.signIn("ana@example.com", "wrong")).rejects.toEqual(
      new ApiError(401, "The email or password is wrong.", { title: "The email or password is wrong." }),
    );
  });
});

describe("api.currentSession", () => {
  it("returns null when nobody is signed in", async () => {
    mockFetch(new Response(null, { status: 401 }));

    await expect(api.currentSession()).resolves.toBeNull();
  });

  it("returns the session and prepares the antiforgery token", async () => {
    const fetchMock = mockFetch(json(session), json({ token: "af-2" }));

    await expect(api.currentSession()).resolves.toEqual(session);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns the session without waiting for the token, and a write still carries it", async () => {
    // Reads need no token, so the app starts at once and the token arrives beside its first reads (VEY-119).
    let giveToken: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockResolvedValueOnce(json(session));
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (giveToken = resolve)));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.currentSession()).resolves.toEqual(session);

    const write = api.signOut();
    giveToken(json({ token: "af-3" }));
    await write;

    expect(new Headers(initOf(fetchMock, 2)?.headers).get("X-Veyra-Antiforgery")).toBe("af-3");
  });
});

describe("requests", () => {
  it("send cookies for the same origin only and ask for JSON", async () => {
    const fetchMock = mockFetch(json({ required: false }));

    await api.setupStatus();

    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/setup");
    expect(initOf(fetchMock, 0)?.credentials).toBe("same-origin");
    expect(new Headers(initOf(fetchMock, 0)?.headers).get("Accept")).toBe("application/json");
  });

  it("use a readable message when the API sends no problem details", async () => {
    mockFetch(new Response("oops", { status: 500 }));

    await expect(api.setupStatus()).rejects.toEqual(new ApiError(500, "Veyra answered with status 500."));
  });
});

describe("times in the person's zone (VEY-22)", () => {
  afterEach(() => setDisplayZone("UTC"));

  it("asks for the alert summary and list with days in the display zone", async () => {
    setDisplayZone("Asia/Tokyo");
    const fetchMock = mockFetch(json({ days: [] }), json({ items: [], next: null }));

    await api.alertSummary(30, null);
    await api.alerts({ days: 30, state: "all", rules: [], text: "", environment: null }, null);

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("timeZone=Asia%2FTokyo");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("timeZone=Asia%2FTokyo");
  });

  it("asks for the alerts that opened in a window with from and to", async () => {
    const fetchMock = mockFetch(json({ items: [], next: null }));

    await api.alerts(
      {
        days: 1,
        window: { from: "2026-11-25T14:00:00.000Z", to: "2026-11-26T14:00:00.000Z" },
        state: "all",
        rules: [],
        text: "",
        environment: null,
      },
      null,
    );

    const asked = new URL(String(fetchMock.mock.calls[0]?.[0]), "http://localhost").searchParams;
    expect(asked.get("from")).toBe("2026-11-25T14:00:00.000Z");
    expect(asked.get("to")).toBe("2026-11-26T14:00:00.000Z");
  });

  it("keeps the zone on the account, or clears it with null", async () => {
    const fetchMock = mockFetch(new Response(null, { status: 204 }));

    await api.setTimeZone("Europe/Berlin");

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/v1/account/time-zone");
    expect(initOf(fetchMock, 0)?.method).toBe("PUT");
    expect(initOf(fetchMock, 0)?.body).toBe(JSON.stringify({ timeZone: "Europe/Berlin" }));
  });
});

describe("the reads of the Console screens (ADR 0029)", () => {
  it("sends the explorer's service and host to the chart read", async () => {
    const fetchMock = mockFetch(json({ lines: [] }));

    await api.metricChart({
      name: "http.server.request.duration",
      show: "p95",
      split: "service.name",
      service: "checkout",
      host: "web-01",
      range: "24h",
    });

    const sent = new URL(String(fetchMock.mock.calls[0]?.[0]), "http://veyra");
    expect(sent.pathname).toBe("/api/v1/metrics/chart");
    expect(sent.searchParams.get("service")).toBe("checkout");
    expect(sent.searchParams.get("host")).toBe("web-01");
    expect(sent.searchParams.get("split")).toBe("service.name");
  });

  it("leaves the service and the host out when none is chosen", async () => {
    const fetchMock = mockFetch(json({ lines: [] }));

    await api.metricChart({
      name: "system.cpu.utilization",
      show: null,
      split: null,
      service: null,
      host: null,
      range: "1h",
    });

    const sent = new URL(String(fetchMock.mock.calls[0]?.[0]), "http://veyra");
    expect(sent.searchParams.has("service")).toBe(false);
    expect(sent.searchParams.has("host")).toBe(false);
  });

  it("sends Explore's exact service, host, and environment to the metric reads (ADR 0058)", async () => {
    const fetchMock = mockFetch(json({ hosts: [] }), json([]), json({ lines: [] }));

    await api.metricsOverview("1h", { search: "", environment: "staging", service: "orders", host: "web-01" });
    await api.metricNames("cpu", "1h", "staging");
    await api.metricChart({
      name: "system.cpu.utilization",
      show: null,
      split: null,
      service: null,
      host: null,
      environment: "staging",
      range: "1h",
    });

    const [overview, names, chart] = fetchMock.mock.calls.map(
      (call) => new URL(String(call[0]), "http://veyra").searchParams,
    );
    expect(overview?.get("service")).toBe("orders");
    expect(overview?.get("host")).toBe("web-01");
    expect(overview?.has("search")).toBe(false);
    expect(names?.get("environment")).toBe("staging");
    expect(chart?.get("environment")).toBe("staging");
  });

  it("asks for the traces' figures and an alert's context", async () => {
    const fetchMock = mockFetch(json({ traces: 1 }), json({ logs: { items: [] } }));

    await api.traceSummary(new URLSearchParams({ from: "a", to: "b" }));
    await api.alertContext("alert 1");

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/v1/traces/summary?from=a&to=b");
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe("/api/v1/alerts/alert%201/context");
  });

  it("ignores an incident's alerts for the hours asked (ADR 0064)", async () => {
    const fetchMock = mockFetch(json({ token: "af-1" }), json({ id: "inc 42", state: "open" }));

    await api.ignoreIncident("inc 42", 1);

    const call = fetchMock.mock.calls.findIndex(([url]) => String(url).endsWith("/ignore"));
    expect(String(fetchMock.mock.calls[call]?.[0])).toBe("/api/v1/incidents/inc%2042/ignore");
    expect(initOf(fetchMock, call)?.method).toBe("POST");
    expect(initOf(fetchMock, call)?.body).toBe(JSON.stringify({ hours: 1 }));
  });
});

describe("follows and my notifications (ADR 0065)", () => {
  it("follows and unfollows a thing by its kind, environment, and name, each escaped", async () => {
    const fetchMock = mockFetch(new Response(null, { status: 204 }), new Response(null, { status: 204 }));

    await api.follow({ kind: "service", environment: "production", name: "Orders API" });
    await api.unfollow({ kind: "service", environment: "production", name: "Orders API" });

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/v1/account/follows/service/production/Orders%20API");
    expect(initOf(fetchMock, 0)?.method).toBe("PUT");
    expect(initOf(fetchMock, 1)?.method).toBe("DELETE");
  });

  it("names no environment with a dash, so the address keeps its three parts", () => {
    expect(followPath({ kind: "database", environment: "", name: "microsoft.sql_server sql-01" })).toBe(
      "/api/v1/account/follows/database/-/microsoft.sql_server%20sql-01",
    );
    expect(followPath({ kind: "container", environment: "", name: "web-01/shop-api" })).toBe(
      "/api/v1/account/follows/container/-/web-01%2Fshop-api",
    );
  });

  it("keeps the person's own emails with a PUT of every choice", async () => {
    const fetchMock = mockFetch(new Response(null, { status: 204 }));
    const choices = {
      enabled: true,
      about: "Following" as const,
      sendCritical: true,
      sendWarning: false,
      sendResolved: true,
      quietHours: { from: "22:00", until: "07:00", weekends: true },
    };

    await api.setMyNotifications(choices);

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/v1/account/notifications");
    expect(initOf(fetchMock, 0)?.method).toBe("PUT");
    expect(initOf(fetchMock, 0)?.body).toBe(JSON.stringify(choices));
  });
});

describe("the Advice list (ADR 0067)", () => {
  it("sends every filter, each source once, the sort, the cursor, and the limit as request parameters", async () => {
    const answer = { rows: [], things: [], total: 0, nextCursor: null };
    const fetchMock = mockFetch(json(answer));

    const list = await api.advice({
      sources: ["Tuning", "SqlServer"],
      kind: "database",
      environment: "production",
      thing: "database::microsoft.sql_server sql-01",
      sort: "newest",
      cursor: "c-2",
      limit: 3,
    });

    expect(list).toEqual(answer);

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]), "http://veyra.test");

    expect(url.pathname).toBe("/api/v1/advice");
    expect(url.searchParams.getAll("source")).toEqual(["Tuning", "SqlServer"]);
    expect(url.searchParams.get("kind")).toBe("database");
    expect(url.searchParams.get("environment")).toBe("production");
    expect(url.searchParams.get("thing")).toBe("database::microsoft.sql_server sql-01");
    expect(url.searchParams.get("sort")).toBe("newest");
    expect(url.searchParams.get("cursor")).toBe("c-2");
    expect(url.searchParams.get("limit")).toBe("3");
  });

  it("leaves out what is not chosen, so the server uses its defaults", async () => {
    const fetchMock = mockFetch(json({ rows: [], things: [], total: 0, nextCursor: null }));

    await api.advice({ sources: [], kind: null, environment: null, thing: null, sort: "impact" });

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/v1/advice");
  });
});
