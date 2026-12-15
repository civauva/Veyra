import { expect, test, type Page } from "@playwright/test";

import { answerApi } from "./api";

/*
 * The Overview board picks its columns from its own width (ADR 0046), and the same width must give the same columns
 * however the screen got there (VEY-147). Scrollbars are shown here, as on Windows, because a scrollbar that appears
 * once the tiles arrive used to leave the board laid out for the width it had before.
 */
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** The width the board's container queries read, and the columns its grid has. */
async function board(page: Page): Promise<{ width: number; columns: number }> {
  return page.evaluate(() => {
    const screen = document.querySelector<HTMLElement>(".ov");
    const grid = document.querySelector<HTMLElement>(".ov-board");

    if (!screen || !grid) {
      return { width: 0, columns: 0 };
    }

    const style = getComputedStyle(screen);
    const width = screen.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);

    return { width, columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length };
  });
}

test.describe("Overview columns", () => {
  test("lays the board out for its width when it scrolls, on load and after a resize (VEY-147)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "The width just under the breakpoint is a desktop window's.");

    await answerApi(page, { look: "console", view: "simple" });

    // Just under the breakpoint of twelve columns once the scrollbar takes its room, and short enough to scroll.
    await page.setViewportSize({ width: 1110, height: 520 });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "What needs you" })).toBeVisible();

    const loaded = await board(page);

    expect(loaded.width).toBeLessThan(1000);
    expect(loaded.columns).toBe(6);

    await page.setViewportSize({ width: 1111, height: 520 });
    await page.setViewportSize({ width: 1110, height: 520 });

    await expect.poll(() => board(page)).toEqual(loaded);
  });
});
