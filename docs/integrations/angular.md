# Angular

An Angular app sends its errors, its failed and slow API calls, and its Web Vitals from the visitor's browser with the
standard OpenTelemetry JavaScript web SDK. No Veyra package is needed.

Start with [`browser-apps.md`](browser-apps.md): add the app on Settings → Browser apps for its key, and take the SDK
setup it shows. Copy
[`otel.ts`](../../samples/Veyra.Sample.BlazorWasm/browser-sdk/otel.ts) into the app, add its packages, and import it
as a module: it exports `start`, `setPage`, and `reportError`. The snippets below are checked against Angular 22.

## 1. Start it, and let `HttpClient` use `fetch`

```ts
// main.ts
import { ErrorHandler, provideAppInitializer } from "@angular/core";
import { provideHttpClient, withFetch } from "@angular/common/http";
import { bootstrapApplication } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";

import { start } from "./otel";

start({
  endpoint: "https://veyra.example.com/browser/v1",
  key: "vbk_...", // the browser app's send key, such as from environment.ts
  slowMilliseconds: 2000,
});

void bootstrapApplication(AppComponent, {
  providers: [
    provideHttpClient(withFetch()),
    provideRouter(routes),
    { provide: ErrorHandler, useClass: TelemetryErrorHandler },
    provideAppInitializer(namePages),
  ],
});
```

`withFetch()` makes `HttpClient` call through `fetch`, which the SDK's fetch instrumentation traces; without it,
Angular uses `XMLHttpRequest`, which needs the OpenTelemetry XMLHttpRequest instrumentation instead. Start the SDK
before `bootstrapApplication`, so the first API call already carries `traceparent`.

## 2. Hand Angular's errors to it

Angular passes every error it catches to its `ErrorHandler`. Replace it with one that reports the error and still
writes it to the console:

```ts
import { ErrorHandler, Injectable } from "@angular/core";

import { reportError } from "./otel";

/** Sends every error Angular catches to Veyra, and still writes it to the console. */
@Injectable()
export class TelemetryErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    reportError(error);
    console.error(error);
  }
}
```

## 3. Name the page

So Web Vitals group by page without the IDs in its path, tell the SDK the route of every page shown, such as
`/vehicles/{id}` for the route `vehicles/:id`:

```ts
import { inject } from "@angular/core";
import { NavigationEnd, Router } from "@angular/router";
import { filter } from "rxjs";

import { setPage } from "./otel";

/** Tells the SDK the route of every page shown, such as /vehicles/{id}. */
export function namePages(): void {
  const router = inject(Router);

  router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
    const parts: string[] = [];
    let route = router.routerState.snapshot.root;

    while (route.firstChild) {
      route = route.firstChild;

      if (route.routeConfig?.path) {
        parts.push(route.routeConfig.path);
      }
    }

    setPage(`/${parts.join("/")}`.replace(/:(\w+)/g, "{$1}"));
  });
}
```

## Check it

Follow **Check it** in [`browser-apps.md`](browser-apps.md#check-it).
