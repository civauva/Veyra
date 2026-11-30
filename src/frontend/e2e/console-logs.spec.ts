import { expect, test, type Locator } from "@playwright/test";

import { answerApi } from "./api";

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
    await page.goto("/logs");

    await expect(page.getByRole("heading", { level: 1, name: "Logs" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Query" })).toBeVisible();

    for (const region of ["Log volume", "By level", "Events", "Event"]) {
      await expect(page.getByRole("region", { name: region, exact: true })).toBeVisible();
    }

    const filters = page.getByRole("group", { name: "Filters" });
    for (const chip of ["Level", "Service", "Environment", "Host", "Trace"]) {
      await expect(filters.getByRole("button", { name: new RegExp(`^${chip}:`) })).toBeVisible();
    }
    await expect(filters.getByRole("button", { name: /^Time/ })).toHaveCount(0);

    const inspector = page.getByRole("region", { name: "Event", exact: true });
    await expect(inspector).toContainText("Exception");
    await expect(inspector).toContainText("System.TimeoutException");
    await expect(inspector).toContainText("Correlation");
    await expect(page.getByRole("region", { name: "Events" })).toContainText("web-02");
    await expect(page.getByRole("region", { name: "By level" })).toContainText("2,610");

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways).toBe(false);
  });

  test("names attributes in plain words, with the key under the name in the Advanced view (VEY-94)", async ({
    page,
  }) => {
    await answerApi(page, { look: "console", view: "simple" });
    await page.goto("/logs");
    const inspector = page.getByRole("region", { name: "Event", exact: true });
    const route = inspector.getByRole("term").filter({ hasText: "Route" });

    await expect(route).toHaveText("Route");
    await expect(route.locator("[title*='http.route']")).toBeVisible();

    await page.getByRole("button", { name: "Simple view" }).click();
    await page.getByRole("menuitemradio", { name: /^Advanced/ }).click();

    await expect(route).toContainText("http.route");
  });

  test("runs a query on the server, shows its terms as chips, and removes one", async ({ page }) => {
    const searches = await answerApi(page, { look: "console" });
    await page.goto("/logs");

    const bar = page.getByRole("textbox", { name: "Query" });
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
    await page.goto("/logs?q=level%3E%3Dwarnig");

    await expect(page.getByRole("alert")).toContainText("At 8:");
    await expect(page.getByRole("textbox", { name: "Query" })).toHaveAttribute("aria-invalid", "true");
  });

  test("filters by a level from By level, and opens a saved view", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/logs");

    await page
      .getByRole("region", { name: "By level" })
      .getByRole("button", { name: /^Warning/ })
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
    await page.goto("/logs?q=host%3Aweb-02");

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

  test("steps through events and shows the inspector's tabs", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/logs");

    const inspector = page.getByRole("region", { name: "Event", exact: true });
    await expect(inspector).toContainText("1 of 3,540");
    await inspector.getByRole("button", { name: "Next event" }).click();
    await expect(inspector).toContainText("2 of 3,540");

    await inspector.getByRole("button", { name: "Previous event" }).click();
    await inspector.getByRole("tab", { name: /^Related/ }).click();
    await expect(inspector.getByRole("tabpanel")).toContainText("payments-gateway");
    await inspector.getByRole("tab", { name: "JSON" }).click();
    await expect(inspector.getByRole("tabpanel")).toContainText('"serviceName"');
  });

  test("opens a record of the trace from Related, whether the list holds it or not (VEY-115)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/logs");

    const inspector = page.getByRole("region", { name: "Event", exact: true });
    await expect(inspector).toContainText("1 of 3,540");
    await inspector.getByRole("tab", { name: /^Related/ }).click();
    await inspector.getByRole("button", { name: /ledger-api/ }).click();

    // The record outside the list: Details opens, the head clamps the message, and Details shows all of it.
    await expect(inspector.getByRole("tab", { name: "Details" })).toHaveAttribute("aria-selected", "true");
    await expect(inspector).toContainText("From the trace");
    await expect(inspector.getByRole("heading", { level: 3 })).toContainText("Failed executing DbCommand");
    await expect(inspector.getByRole("tabpanel")).toContainText("Message");
    await expect(inspector.getByRole("tabpanel")).toContainText("[LEDGER_ENTRIES]");

    // A record the list holds: it is chosen in the list too.
    await inspector.getByRole("tab", { name: /^Related/ }).click();
    await inspector.getByRole("button", { name: /\(#3\)/ }).click();
    await expect(inspector).toContainText("4 of 3,540");
    await expect(page.getByRole("region", { name: "Events" }).locator("tr.chosen")).toContainText("(#3)");
  });

  test("gives the inspector room: wide, as tall as the screen, and JSON filling it (VEY-115)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "The inspector stands beside the events on a desktop only.");
    await answerApi(page, { look: "console" });
    await page.goto("/logs");

    const inspector = page.getByRole("region", { name: "Event", exact: true });
    const events = page.getByRole("region", { name: "Events" });
    await expect(inspector).toContainText("1 of 3,540");
    const beside = await box(inspector);
    const list = await box(events);
    expect(beside.width).toBeGreaterThan(0.6 * list.width);

    // Attribute values start at the left, under or beside their names, instead of hugging the right edge.
    const value = inspector.getByRole("definition").first();
    expect(await value.evaluate((node) => getComputedStyle(node).textAlign)).not.toBe("right");

    await inspector.getByRole("tab", { name: "JSON" }).click();
    const json = await box(inspector.getByRole("tabpanel").locator("pre"));
    expect(json.height).toBeGreaterThan(0.5 * 900);

    // The inspector stays in view while the screen scrolls down the events.
    await page.locator(".cn-screen").evaluate((node) => node.scrollBy(0, 1_200));
    await expect.poll(async () => (await box(inspector)).y).toBeGreaterThanOrEqual(0);
    await expect.poll(async () => (await box(inspector)).y).toBeLessThan(120);
  });

  test("opens the event large, steps in it, and goes back with Escape (VEY-117)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/logs");

    const inspector = page.getByRole("region", { name: "Event", exact: true });
    const events = page.getByRole("region", { name: "Events" });
    const large = inspector.getByRole("button", { name: "Show the event large" });
    await expect(large).toHaveAttribute("aria-pressed", "false");

    await large.click();
    await expect(large).toHaveAttribute("aria-pressed", "true");
    await expect(events).toBeHidden();
    const screen = await box(page.locator(".cn-screen"));
    expect((await box(inspector)).width).toBeGreaterThan(0.85 * screen.width);

    await inspector.getByRole("button", { name: "Next event" }).click();
    await expect(inspector).toContainText("2 of 3,540");

    await page.keyboard.press("Escape");
    await expect(events).toBeVisible();
    await expect(large).toHaveAttribute("aria-pressed", "false");
  });

  test("shows the stack trace as frames with the framework's folded away (VEY-117)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/logs");

    const stack = page.getByRole("list", { name: "Stack trace" });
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
    await page.goto("/logs");

    const inspector = page.getByRole("region", { name: "Event", exact: true });
    await expect(inspector.getByRole("heading", { name: "Request", level: 5 })).toBeVisible();
    await expect(inspector.getByRole("term").filter({ hasText: /^Route/ })).toHaveCount(1);
    await expect(inspector.getByRole("term").filter({ hasText: /^Trace ID/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Simple view" }).click();
    await page.getByRole("menuitemradio", { name: /^Advanced/ }).click();

    const route = inspector.getByRole("term").filter({ hasText: /^Route/ });
    await expect(route).toContainText("http.route");
    await expect(route).toContainText("Route");
    await expect(inspector.getByRole("term").filter({ hasText: /^Trace ID/ })).toHaveCount(1);
  });

  test("opens a frame's code and how often it failed there, and shows those records (VEY-118)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/logs");

    const stack = page.getByRole("list", { name: "Stack trace" });
    const frame = stack.getByRole("button", { name: "PspClient.cs:88" });
    await expect(frame).toHaveAttribute("aria-expanded", "false");
    await frame.click();
    await expect(frame).toHaveAttribute("aria-expanded", "true");

    const lines = stack.getByRole("list", { name: /Payments\/PspClient\.cs, lines 81 to 95/ });
    await expect(lines.locator("[aria-current='true']")).toContainText("throw new TimeoutException");
    await expect(stack).toContainText("branch main; the build that wrote the record may differ");
    await expect(stack.getByRole("status")).toContainText("12 records of payments-gateway in this range passed here");

    await stack.getByRole("button", { name: "Show them" }).click();
    await expect(page.getByRole("textbox", { name: "Query" })).toHaveValue(
      'service:payments-gateway stack:"PspClient.cs:line 88"',
    );
  });

  test("says why a frame shows no code (VEY-118)", async ({ page }) => {
    await answerApi(page, { look: "console" });
    await page.goto("/logs");

    const stack = page.getByRole("list", { name: "Stack trace" });
    await stack.getByRole("button", { name: "ErrorMiddleware.cs:31" }).click();

    await expect(stack).toContainText("GitHub has no file Web/ErrorMiddleware.cs at main.");
  });
});
