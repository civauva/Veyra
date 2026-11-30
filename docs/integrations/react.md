# React

A React app sends its errors, its failed and slow API calls, and its Web Vitals from the visitor's browser with the
standard OpenTelemetry JavaScript web SDK. No Veyra package is needed.

Start with [`browser-apps.md`](browser-apps.md): add the app on Settings → Browser apps for its key, and take the SDK
setup it shows. Copy
[`otel.ts`](../../samples/Veyra.Sample.BlazorWasm/browser-sdk/otel.ts) into the app, add its packages, and import it
as a module: it exports `start`, `setPage`, and `reportError`. The snippets below are checked against React 19 and
React Router 8.

## 1. Start it before the app

```tsx
// main.tsx
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";

import { reportError, start } from "./otel";

start({
  endpoint: import.meta.env.VITE_VEYRA_ENDPOINT, // https://veyra.example.com/browser/v1
  key: import.meta.env.VITE_VEYRA_KEY, // the browser app's vbk_ key
  slowMilliseconds: 2000,
});
```

Start it before the first render, so the first API call already carries `traceparent`. Calls made with `fetch`, and
libraries built on it, are traced; calls made with `XMLHttpRequest` need the OpenTelemetry XMLHttpRequest
instrumentation as well.

## 2. Hand React's errors to it

React 19 tells the root about every error a component throws: the ones no error boundary caught, and the ones one did.
Report both, with the component stack:

```tsx
createRoot(document.getElementById("root")!, {
  onUncaughtError: (error, info) => reportError(error, { "react.component_stack": info.componentStack ?? "" }),
  onCaughtError: (error, info) => reportError(error, { "react.component_stack": info.componentStack ?? "" }),
}).render(<RouterProvider router={router} />);
```

Errors outside rendering, such as in an event handler or a promise, arrive through `window`'s `error` and
`unhandledrejection`, which `otel.ts` already listens to.

## 3. Name the page

So Web Vitals group by page without the IDs in its path, give each route its template in its `handle`, and tell the
SDK on every navigation:

```tsx
import { useEffect } from "react";
import { createBrowserRouter, Outlet, useMatches } from "react-router";

import { setPage } from "./otel";

/** Tells the SDK the route of the page shown, from the route's handle. */
function PageName() {
  const page = (useMatches().at(-1)?.handle as { page?: string } | undefined)?.page;

  useEffect(() => {
    if (page) {
      setPage(page);
    }
  }, [page]);

  return null;
}

function Layout() {
  return (
    <>
      <PageName />
      <Outlet />
    </>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [{ path: "/vehicles/:id", element: <Vehicle />, handle: { page: "/vehicles/{id}" } }],
  },
]);
```

## Check it

Follow **Check it** in [`browser-apps.md`](browser-apps.md#check-it).
