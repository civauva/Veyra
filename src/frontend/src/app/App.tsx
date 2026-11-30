import { Suspense, type ComponentType } from "react";
import { Navigate, Route, Routes } from "react-router";

import { SetupScreen } from "../auth/SetupScreen";
import { SignInScreen } from "../auth/SignInScreen";
import { useSession } from "../session/useSession";
import { mayOpen, navFor, screenOf } from "./look";
import { currentLook } from "./looks";
import { PreviewBanner } from "./PreviewBanner";
import { routes } from "./routes";

/**
 * The root of the Veyra UI. Which screens exist depends on the session: first-run setup, sign-in, or the app itself.
 * The URL is kept while signed out, so after signing in the person lands where they were going. Signed in, the
 * current look draws the frame and the home, and the route registry gives every other screen (ADR 0021), each only when
 * the person's teams open its area (ADR 0047).
 */
export function App() {
  const { state } = useSession();

  switch (state.status) {
    case "loading":
      return <p className="app-loading">Loading…</p>;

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
          <Routes key={who}>
            <Route element={<look.Shell session={state.session} />}>
              {/* Routes whose area the person may not open are left out, so their paths fall through (ADR 0047). */}
              {open.map((route) => {
                const Screen = screenOf(look, route);

                return route.path === "/" ? (
                  <Route key={route.id} index element={<Opened screen={Screen} />} />
                ) : (
                  <Route key={route.id} path={route.path} element={<Opened screen={Screen} />} />
                );
              })}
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
 * A screen inside the look's shell. Screens other than the home load their code when first opened (VEY-119); until it
 * arrives, the shell stays and the screen's place says it is opening.
 *
 * @param props.screen - The screen to show.
 */
function Opened({ screen: Screen }: { screen: ComponentType }) {
  return (
    <Suspense fallback={<p className="app-loading">Opening…</p>}>
      <Screen />
    </Suspense>
  );
}
