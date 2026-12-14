import { expect, test, type Locator, type Page } from "@playwright/test";

import { answerApi } from "./api";

/** Opens the first line of the list where it stands, and answers it. */
async function openFirstLine(page: Page) {
  await page.getByRole("region", { name: "Lines" }).locator("tbody tr").first().getByRole("button").first().click();

  return page.getByRole("group", { name: "Line" }).first();
}

/** The box of an element that is on the screen. */
async function box(locator: Locator) {
  const found = await locator.boundingBox();

  if (found === null) {
    throw new Error("The element is not on the screen.");
  }

  return found;
}

test.describe("Console Log explorer (VEY-74)", () => {
  test("shows every part of the reference, with the time left to the top bar", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Query" })).toBeVisible();

    for (const region of ["Log volume", "Lines"]) {
      await expect(page.getByRole("region", { name: region, exact: true })).toBeVisible();
    }

    // The filters sit in the query's card, with the query they edit (VEY-238).
    const filters = page.locator(".ex-bar").getByRole("group", { name: "Filters" });
    for (const chip of ["Level", "Service", "Environment", "Host", "Trace"]) {
      await expect(filters.getByRole("button", { name: new RegExp(`^${chip}:`) })).toBeVisible();
    }
    await expect(filters.getByRole("button", { name: /^Time/ })).toHaveCount(0);

    // No inspector beside the list: a line opens where it stands, with everything it carries (ADR 0058).
    await expect(page.getByRole("region", { name: "Event", exact: true })).toHaveCount(0);
    const line = await openFirstLine(page);
    await expect(line).toContainText("Exception");
    await expect(line).toContainText("System.TimeoutException");
    await expect(line.getByRole("region", { name: "Trace" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Lines" })).toContainText("web-02");
    await expect(
      page.getByRole("region", { name: "Log volume" }).getByRole("link", { name: /^Info 2,610/ }),
    ).toBeVisible();

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("names attributes in plain words, with the key under the name in the Advanced view (VEY-94)", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/explore/logs");

    // Simple opens a line where it stands (ADR 0058), with the attributes that matter in plain words.
    await page.getByRole("region", { name: "Lines" }).locator("tbody button").first().click();
    const route = page.getByRole("group", { name: "Line" }).getByRole("term").filter({ hasText: "Route" });

    await expect(route).toHaveText("Route");
    await expect(route.locator("[title*='http.route']")).toBeVisible();

    await page.getByRole("button", { name: "Simple view" }).click();
    await page.getByRole("menuitemradio", { name: /^Advanced/ }).click();

    // Advanced adds every attribute under the opened line, with its key under its name.
    const request = page.getByRole("group", { name: "Line" }).getByRole("region", { name: "Request" });
    await expect(request.getByRole("term").filter({ hasText: "Route" })).toContainText("http.route");
  });

  test("runs a query on the server, shows its terms as chips, and removes one", async ({ page }) => {
    const searches = await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    const bar = page.getByRole("combobox", { name: "Query" });
    await bar.fill("service:payments-gateway AND host:web-02");
    await page.getByRole("button", { name: /Run/ }).click();

    await expect(page).toHaveURL(/q=service/);
    await expect
      .poll(() => searches.some((request) => request.url().includes("q=service%3Apayments-gateway")))
      .toBe(true);
    const filters = page.getByRole("group", { name: "Filters" });
    await expect(filters.getByRole("button", { name: /^Service: payments-gateway/ })).toBeVisible();
    await expect(filters.getByRole("button", { name: /^Host: web-02/ })).toBeVisible();

    await filters.getByRole("button", { name: "Remove the host filter" }).click();
    await expect(bar).toHaveValue("service:payments-gateway");
  });

  test("says where a query went wrong", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs?q=level%3E%3Dwarnig");

    await expect(page.getByRole("alert")).toContainText("At 8:");
    await expect(page.getByRole("combobox", { name: "Query" })).toHaveAttribute("aria-invalid", "true");
  });

  test("filters by a level from the volume's legend, and opens a saved view", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    await page
      .getByRole("region", { name: "Log volume" })
      .getByRole("link", { name: /^Warning/ })
      .click();
    await expect(page).toHaveURL(/q=level%3Awarning/);

    await page.getByRole("button", { name: /^View:/ }).click();
    await page
      .getByRole("dialog", { name: "Saved views" })
      .getByRole("button", { name: /^Orders/ })
      .click();
    await expect(page).toHaveURL(/q=service%3Aorders-api/);
    await expect(page.getByRole("button", { name: /^View: Orders/ })).toBeVisible();
  });

  test("saves the query as a view", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs?q=host%3Aweb-02");

    const saved = page.waitForRequest(
      (request) => request.url().endsWith("/api/v1/views") && request.method() === "POST",
    );
    await page.getByRole("button", { name: "Save view" }).click();
    const dialog = page.getByRole("dialog", { name: "Save view" });
    await dialog.getByRole("textbox", { name: "Name" }).fill("Web two");
    await dialog.getByRole("checkbox", { name: "Share with everyone" }).check();
    await dialog.getByRole("button", { name: "Save" }).click();

    expect((await saved).postDataJSON()).toMatchObject({ name: "Web two", query: "host:web-02", shared: true });
  });

  test("opens a line where it stands, with its trace's records and its JSON", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    const line = await openFirstLine(page);
    const records = line.getByRole("region", { name: "Trace" });
    await expect(records.locator("[aria-current='true']")).toContainText("This line");
    await expect(line.getByRole("button", { name: "Copy JSON" })).toBeVisible();

    // Another line opens in its place in the list; the first closes.
    const second = page.getByRole("region", { name: "Lines" }).locator("tbody tr").nth(2);
    await second.getByRole("button").first().click();
    await expect(page.getByRole("group", { name: "Line" })).toHaveCount(1);
    await expect(page.getByRole("region", { name: "Lines" }).locator("tr.chosen")).toHaveCount(1);
  });

  test("opens a record of the trace from Related, whether the list holds it or not (VEY-115)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    const line = await openFirstLine(page);
    const records = line.getByRole("region", { name: "Trace" }).first();
    await records.getByRole("button", { name: /ledger-api/ }).click();

    // The record outside the list opens under the line, with its whole message.
    const picked = line.getByRole("region", { name: "From the trace" });
    await expect(picked).toContainText("Failed executing DbCommand");
    await expect(picked).toContainText("[LEDGER_ENTRIES]");

    // A record the list holds opens where it stands in the list. The record under the line lists its trace's records
    // too; the first list is the line's own.
    await records
      .getByRole("button", { name: /\(#3\)/ })
      .first()
      .click();
    await expect(page.getByRole("region", { name: "Lines" }).locator("tr.chosen")).toContainText("(#3)");
  });

  test("gives an opened line the list's width: its trace beside its stack and attributes on a wide screen (VEY-203)", async ({
    page,
  }) => {
    test.skip(
      (page.viewportSize()?.width ?? 0) < 1180,
      "The Trace card stands beside the stack and the attributes on a wide screen only.",
    );
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    const line = await openFirstLine(page);
    const list = await box(page.getByRole("region", { name: "Lines" }));
    expect((await box(line)).width).toBeGreaterThan(0.85 * list.width);

    // The stack trace and the attributes on the left, the Trace card on the right, each value starting at the left.
    const stack = await box(line.getByRole("list", { name: "Stack trace" }));
    const trace = await box(line.getByRole("region", { name: "Trace" }));
    expect(trace.x).toBeGreaterThan(stack.x + stack.width);
    const value = line.locator(".ex-attrs").getByRole("definition").first();
    expect(await value.evaluate((node) => getComputedStyle(node).textAlign)).not.toBe("right");
  });
  test("explains a deadlock victim's line in Simple: what happened, the first steps, how often (ADR 0062)", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", view: "simple", deadlock: true });
    await page.goto("/explore/logs");

    const line = await openFirstLine(page);

    await expect(
      line.getByRole("heading", { name: "SQL Server chose this request as a deadlock victim." }),
    ).toBeVisible();
    await expect(line.getByRole("list", { name: "Seen before" })).toContainText("14× in 24 h");
    await expect(line.getByRole("list", { name: "Seen before" })).toContainText("since 2.3.1");
    await expect(line.getByText(/^Session 55 and another session/)).toBeVisible();
    await expect(line.getByRole("region", { name: "How to fix it" }).getByRole("listitem")).toHaveCount(2);
    // Short: no picture, no history; the long message folded until asked.
    await expect(line.getByRole("img")).toHaveCount(0);
    await expect(line.getByRole("region", { name: "Seen before" })).toHaveCount(0);
    await line.getByRole("button", { name: "show the whole message" }).click();
    await expect(line).toContainText("Führen Sie die Transaktion erneut aus.");

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("explains a deadlock victim's line in Advanced: the deadlock, the lines like it, its request (ADR 0062)", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", deadlock: true });
    await page.goto("/explore/logs");

    const line = await openFirstLine(page);

    // The deadlock it lost as a picture, opening on its server's Blocking area.
    await expect(line.getByRole("img", { name: /wanted each other's locks/ })).toBeVisible();
    await expect(line.getByRole("link", { name: "Open the deadlock →" })).toHaveAttribute(
      "href",
      /^\/databases\/microsoft\.sql_server\/VPOWER-SQL\/blocking.*#blocking-deadlocks-part$/,
    );
    // The lines like it: a bar per hour, the pointer on one saying its count, the day they began with its version.
    const seen = line.getByRole("region", { name: "Seen before" });
    const hours = seen.getByRole("group", { name: "Lines like it by hour" }).locator("[data-mark=bar]");
    await expect(hours).toHaveCount(24);
    await hours.last().hover();
    await expect(seen.getByRole("status")).toContainText("5 lines");
    await expect(seen.locator("[data-mark=dot].change")).toHaveAttribute("aria-label", /, 2\.3\.1\. Click/);
    // Its request drawn from the trace, a bar opening its span, and its attributes as what they are.
    const request = line.getByRole("region", { name: "In its request" });
    await expect(request.locator("[data-mark=span]").first()).toHaveAttribute("href", /^\/traces\//);
    await expect(request.locator("[data-mark=record].own")).toContainText("this line");
    await expect(line.getByRole("button", { name: "Copy board.uid" })).toBeVisible();

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);

    // What a deadlock is: the Deadlocks rule's page for this server, saying what one means and how to stop them.
    await line.getByRole("link", { name: "What a deadlock is →" }).click();
    await expect(page).toHaveURL(/\/alerts\/rules\/db-deadlocks\?kind=database&name=microsoft\.sql_server\+VPOWER-SQL/);
    await expect(page.getByRole("heading", { name: "What it means" })).toBeVisible();
    await expect(page.getByText(/waited for each other's locks/)).toBeVisible();
  });

  test("shows the stack trace as frames with the framework's folded away (VEY-117)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    const stack = (await openFirstLine(page)).getByRole("list", { name: "Stack trace" });
    await expect(stack).toContainText("PspClient.AuthorizeAsync");
    await expect(stack).toContainText("PspClient.cs:88");
    await expect(stack).toContainText("ErrorMiddleware.cs:31");
    await expect(stack).not.toContainText("ActionMethodExecutor");

    const folded = stack.getByRole("button", { name: "3 framework frames" });
    await expect(folded).toHaveAttribute("aria-expanded", "false");
    await folded.click();
    await expect(stack).toContainText("ActionMethodExecutor");
  });

  test("groups the attributes and shows a repeated one once (VEY-117)", async ({ page }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/explore/logs");

    // In Simple a line opened where it stands shows the route once, and not the trace it leads to.
    await page.getByRole("region", { name: "Lines" }).locator("tbody button").first().click();
    const line = page.getByRole("group", { name: "Line" });
    await expect(line.getByRole("term").filter({ hasText: /^Route/ })).toHaveCount(1);
    await expect(line.getByRole("term").filter({ hasText: /^Trace ID/ })).toHaveCount(0);
    await expect(line.getByRole("link", { name: "Its request →" })).toBeVisible();

    await page.getByRole("button", { name: "Simple view" }).click();
    await page.getByRole("menuitemradio", { name: /^Advanced/ }).click();

    // Advanced adds every attribute under the same opened line, grouped; the trace's ID is on its Trace card, once.
    await expect(line.getByRole("heading", { name: "Request", level: 5 })).toBeVisible();
    const route = line
      .getByRole("region", { name: "Request" })
      .getByRole("term")
      .filter({ hasText: /^Route/ });
    await expect(route).toContainText("http.route");
    await expect(route).toContainText("Route");
    await expect(line.getByRole("term").filter({ hasText: /^Trace ID/ })).toHaveCount(0);
    await expect(line.getByRole("region", { name: "Trace" }).getByRole("term").first()).toContainText("TraceId");
  });

  test("opens a frame's code and how often it failed there, and shows those records (VEY-118)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    const stack = (await openFirstLine(page)).getByRole("list", { name: "Stack trace" });
    const frame = stack.getByRole("button", { name: "PspClient.cs:88" });
    await expect(frame).toHaveAttribute("aria-expanded", "false");
    await frame.click();
    await expect(frame).toHaveAttribute("aria-expanded", "true");

    const lines = stack.getByRole("list", { name: /Payments\/PspClient\.cs, lines 81 to 95/ });
    await expect(lines.locator("[aria-current='true']")).toContainText("throw new TimeoutException");
    await expect(stack).toContainText("branch main; the build that wrote the record may differ");
    await expect(stack.getByRole("status")).toContainText("12 records of payments-gateway in this range passed here");

    await stack.getByRole("button", { name: "Show them" }).click();
    await expect(page.getByRole("combobox", { name: "Query" })).toHaveValue(
      'service:payments-gateway stack:"PspClient.cs:line 88"',
    );
  });

  test("says why a frame shows no code (VEY-118)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    const stack = (await openFirstLine(page)).getByRole("list", { name: "Stack trace" });
    await stack.getByRole("button", { name: "ErrorMiddleware.cs:31" }).click();

    await expect(stack).toContainText("GitHub has no file Web/ErrorMiddleware.cs at main.");
  });

  test("shows only a bar's slice when the bar is clicked, and Back widens it again (VEY-180)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/explore/logs");

    const volume = page.getByRole("region", { name: "Log volume", exact: true });
    const plot = volume.getByRole("application", { name: /^Log volume by level: use the arrow keys/ });
    const bars = volume.getByRole("link", { name: /Click to show only this slice$/ });
    await expect(bars).toHaveCount(30);
    // Every bar is a link to its slice, with the query kept (ADR 0058).
    expect(await bars.first().getAttribute("href")).toMatch(/^\/explore\/logs\?/);

    // The first of the volume's 30 bars of 2 minutes, from 06:34 UTC.
    await bars.first().click();
    await expect.poll(() => new URL(page.url()).searchParams.get("from")).toBe("2026-11-09T06:34:00.000Z");
    expect(new URL(page.url()).searchParams.get("to")).toBe("2026-11-09T06:36:00.000Z");
    expect(new URL(page.url()).searchParams.get("range")).toBeNull();

    await page.goBack();
    await expect.poll(() => new URL(page.url()).searchParams.get("from")).toBeNull();

    // The keyboard: the chart is one stop, the arrows read a bar, and Enter shows its slice. Away from the pointer,
    // focus starts on the last bar, 07:32.
    await page.mouse.move(0, 0);
    await plot.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => new URL(page.url()).searchParams.get("from")).toBe("2026-11-09T07:32:00.000Z");
  });
});
