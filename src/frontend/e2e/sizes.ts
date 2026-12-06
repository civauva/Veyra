import type { TestInfo } from "@playwright/test";

/**
 * Whether the test runs in a desktop window: the laptop's 1440 px or the wide 2560 px (ADR 0058). Both have the room
 * for side-by-side layouts that tablets and phones stack.
 *
 * @param testInfo - The running test, whose project names the window's size.
 * @returns True for the desktop and wide projects.
 */
export function onDesktop(testInfo: TestInfo): boolean {
  return testInfo.project.name === "desktop" || testInfo.project.name === "wide";
}
