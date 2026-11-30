// Shared setup for every test file.
import "@testing-library/jest-dom/vitest";

import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Screens load their code when first opened (VEY-119). The first import of a screen in a test file is transformed on
// the spot and can take over a second on a busy machine, so the find and waitFor helpers wait up to five seconds.
configure({ asyncUtilTimeout: 5000 });

// Remove what a test rendered and forget recorded calls, so no test sees another test's page or mocks.
// Testing Library only does this by itself when Vitest globals are on, which this project does not use.
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
