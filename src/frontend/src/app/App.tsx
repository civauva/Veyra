import { Suspense, type ComponentType } from "react";
import { Navigate, Route, Routes } from "react-router";

import { SetupScreen } from "../auth/SetupScreen";
import { SignInScreen } from "../auth/SignInScreen";
import { useSession } from "../session/useSession";
import { useDisplayNames } from "../things/useDisplayNames";
import { mayOpen, navFor, screenOf, titleIn } from "./look";
import { currentLook } from "./looks";
import { PreviewBanner } from "./PreviewBanner";
import { useShell } from "./shellContext";
import { routes } from "./routes";
import { BusyBox } from "../ui/BusyBox";
import { useFollowWay, useNameWay } from "../ui/wayBack";
import { Moved, movedRoutes } from "./moved";

/**
 * The root of the Veyra UI. Which screens exist depends on the session: first-run setup, sign-in, or the app itself.
 * The URL is kept while signed out, so after signing in the person lands where they were going. Signed in, the
 * current look draws the frame and the home, and the route registry gives every other screen (ADR 0021), each only when
 * the person's teams open its area (ADR 0047).
 */
export function App() {
  const { state } = useSession();

  // Alert titles and other words name things by their display names, read outside any component (VEY-256): the whole
  // app draws again when the names arrive or change, so the words follow them.
  useDisplayNames();

  switch (state.status) {
    case "loading":
      return <BusyBox message="Opening Veyra…" />;

    case "error":
      return (
        <p className="app-loading" role="alert">
          Veyra could not be reached: {state.message}
        </p>
      );

    case "setup":
      return <SetupScreen />;

    case "signedOut":
      return <SignInScreen notice={state.notice} />;

    case "signedIn": {
      const look = currentLook(state.session);
      const open = routes.filter((route) => mayOpen(route, state.session));
      // Where an address the person may not open leads: the home, or else the first screen of the menu they may open.
      const landing = open.some((route) => route.id === "home")
        ? "/"
        : (navFor(look, state.session)[0]?.items[0]?.route.path ?? null);

      // A preview starting or ending is another person: the frame and every screen start afresh (ADR 0047).
      const who = `${state.session.id}:${state.session.previewBy?.id ?? ""}`;

      return (
        <>
          {state.session.previewBy && <PreviewBanner session={state.session} />}
          <FollowWay />
          <Routes key={who}>
            <Route element={<look.Shell session={state.session} />}>
              {/* Routes whose area the person may not open are left out, so their paths fall through (ADR 0047). */}
              {open.map((route) => {
                const Screen = screenOf(look, route);

                const name = titleIn(look, route);

                return route.path === "/" ? (
                  <Route key={route.id} index element={<Opened screen={Screen} name={name} />} />
                ) : (
                  <Route key={route.id} path={route.path} element={<Opened screen={Screen} name={name} />} />
                );
              })}
              {/* Addresses ADR 0058 moved still arrive, from bookmarks and older links. */}
              {movedRoutes.map((moved) => (
                <Route key={moved.from} path={moved.from} element={<Moved to={moved.to} />} />
              ))}
              <Route path="*" element={landing ? <Navigate to={landing} replace /> : <NothingOpen />} />
            </Route>
          </Routes>
        </>
      );
    }
  }
}

/**
 * What a person in no team sees (ADR 0047): no area is open to them yet, so instead of a screen the server would refuse,
 * a line that says why and who can change it.
 */
function NothingOpen() {
  return (
    <main className="app-loading" role="status">
      Nothing is open to you yet. An Admin opens parts of Veyra by adding you to a team.
    </main>
  );
}

/**
 * Follows the browser's history for the way back (ADR 0058). It sits beside the screens, so redirects are followed too,
 * and steps before a screen names where the person is.
 */
function FollowWay() {
  useFollowWay();

  return null;
}

/**
 * A screen inside the look's shell. Screens other than the home load their code when first opened (VEY-119); until it
 * arrives, the shell stays and the screen's place says it is opening. Until the environment is known, the screen waits,
 * so it reads once, for the right environment (VEY-171).
 *
 * @param props.screen - The screen to show.
 * @param props.name - The menu's name for it, for the next screen's way back when its own trail gives none.
 */
function Opened({ screen: Screen, name }: { screen: ComponentType; name: string }) {
  const { status } = useShell();

  useNameWay(name, true);

  // A screen reads for the environment it shows, so it waits until that is known and reads once (VEY-171).
  if (!status.settled) {
    return <BusyBox message="Opening Veyra…" />;
  }

  return (
    <Suspense fallback={<BusyBox message="Opening the screen…" />}>
      <Screen />
    </Suspense>
  );
}
