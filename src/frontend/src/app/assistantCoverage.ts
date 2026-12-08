import type { RouteId } from "./routes";

/**
 * The routes whose page has no Assistant entry yet (ADR 0070). A test fails when a route has neither an entry nor a
 * place here, and when a route here has an entry: the list may only shrink. The busiest pages come first.
 */
export const entriesToDo: readonly RouteId[] = [];
