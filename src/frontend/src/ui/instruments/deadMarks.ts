/** What can take the focus or a click inside an instrument. */
const interactive = "a, button, input, select, textarea, [role=button], [role=link], [tabindex]";

/** A short name of an element for a failure message: its kind of mark, its name, or its tag. */
function nameOf(element: Element): string {
  const kind = element.getAttribute("data-mark");
  const label = element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 60) ?? "";
  const what = kind ? `${kind} mark` : `<${element.tagName.toLowerCase()}>`;

  return label ? `${what} "${label}"` : what;
}

/** Whether an element can be focused or clicked. */
function isInteractive(element: Element): boolean {
  if (element.tagName.toLowerCase() === "a") {
    return element.hasAttribute("href") || element.hasAttribute("tabindex");
  }

  return element.matches(interactive);
}

/**
 * The marks in a container that break the mark contract (ADR 0058): a mark that can be focused or clicked but leads
 * nowhere, a link without an address, a mark that says it leads somewhere but cannot be reached, and anything inside
 * an instrument that takes the focus or a click without being a mark, a control, or the instrument's surface.
 *
 * Instruments mark themselves with `data-instrument`, their marks with `data-mark` and `data-lead` (`href`, `action`,
 * or `none`), their controls with `data-control` (or a part holding a caller's controls with `data-controls`), and
 * their one Tab stop with `data-surface`.
 *
 * @param container - What a test rendered.
 * @returns One line per problem; empty when every mark leads somewhere or cannot be reached.
 */
export function deadMarks(container: ParentNode): string[] {
  const problems: string[] = [];

  for (const mark of container.querySelectorAll("[data-mark]")) {
    const lead = mark.getAttribute("data-lead");
    const reachable = isInteractive(mark);

    if (lead !== "href" && lead !== "action") {
      if (reachable) {
        problems.push(`${nameOf(mark)} can be focused or clicked but leads nowhere`);
      }

      continue;
    }

    if (!reachable) {
      problems.push(`${nameOf(mark)} says it leads somewhere but cannot be focused or clicked`);
    }

    if (lead === "href") {
      const href = mark.getAttribute("href") ?? "";

      if (href === "" || href === "#" || href.startsWith("javascript:")) {
        problems.push(`${nameOf(mark)} is a link without an address`);
      }
    }

    if (lead === "action" && !mark.matches("button, [role=button]")) {
      problems.push(`${nameOf(mark)} runs an action but is not a button`);
    }

    if (!(mark.getAttribute("aria-label") ?? mark.textContent ?? "").trim()) {
      problems.push(`${nameOf(mark)} has no name`);
    }
  }

  const root = container as Element;
  const instruments = [
    ...(typeof root.matches === "function" && root.matches("[data-instrument]") ? [root] : []),
    ...container.querySelectorAll("[data-instrument]"),
  ];

  for (const instrument of instruments) {
    for (const element of instrument.querySelectorAll(interactive)) {
      if (!isInteractive(element)) {
        continue;
      }

      // A caller's own controls, as "Show 50 more" under a folded row, sit in a part marked data-controls.
      const known =
        element.hasAttribute("data-mark") ||
        element.hasAttribute("data-control") ||
        element.hasAttribute("data-surface") ||
        element.closest("[data-controls]") !== null;

      if (!known) {
        problems.push(`${nameOf(element)} in an instrument can be focused or clicked but is not a mark or a control`);
      } else if (element.hasAttribute("data-mark") && element.parentElement?.closest("[data-mark]")) {
        problems.push(`${nameOf(element)} sits inside another mark`);
      }
    }
  }

  return problems;
}

/**
 * Fails when a container breaks the mark contract (ADR 0058): a focusable or clickable mark that leads nowhere, or an
 * unnamed or unaddressed one. Also fails when the container holds no instrument, so a test cannot pass by drawing
 * nothing. Every instrument's tests call it; screens that draw instruments should too.
 *
 * @param container - What a test rendered.
 * @throws Error listing every problem.
 *
 * @example
 * const { container } = render(<HeatMap … cell={(cell) => …} />);
 * expectNoDeadMarks(container);
 */
export function expectNoDeadMarks(container: ParentNode): void {
  const root = container as Element;
  const found =
    (typeof root.matches === "function" && root.matches("[data-instrument]")) ||
    container.querySelector("[data-instrument]") !== null;

  if (!found) {
    throw new Error("No instrument was drawn: nothing carries data-instrument.");
  }

  const problems = deadMarks(container);

  if (problems.length > 0) {
    throw new Error(`Dead marks:\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
  }
}
