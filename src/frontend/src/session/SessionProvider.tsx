import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { api } from "../api/client";
import type { LookId } from "../api/looks";
import type { Session } from "../api/types";
import { SessionContext, type SessionState, type SessionValue } from "./SessionContext";

/** Props for {@link SessionProvider}. */
interface SessionProviderProps {
  /** The app, which reads the session through {@link useSession}. */
  children: ReactNode;
}

/**
 * Finds out on start whether someone is signed in, or whether Veyra still needs its first administrator, and keeps
 * that state for every screen.
 */
export function SessionProvider({ children }: SessionProviderProps) {
  const [state, setState] = useState<SessionState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const session = await api.currentSession();

        if (session) {
          return { status: "signedIn", session } as const;
        }

        const { required } = await api.setupStatus();

        return required ? ({ status: "setup" } as const) : ({ status: "signedOut" } as const);
      } catch (error) {
        return { status: "error", message: error instanceof Error ? error.message : String(error) } as const;
      }
    }

    void load().then((next) => {
      if (!cancelled) {
        setState(next);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const step = await api.signIn(email, password);

    if (step.session) {
      setState({ status: "signedIn", session: step.session });

      return null;
    }

    return step.next;
  }, []);

  const completeSignIn = useCallback((session: Session) => {
    setState({ status: "signedIn", session });
  }, []);

  const signOut = useCallback(async () => {
    await api.signOut();

    setState({ status: "signedOut" });
  }, []);

  const setTimeZone = useCallback(async (timeZone: string | null) => {
    await api.setTimeZone(timeZone);
    setState((current) =>
      current.status === "signedIn" ? { status: "signedIn", session: { ...current.session, timeZone } } : current,
    );
  }, []);

  const setLook = useCallback(async (look: LookId | null) => {
    await api.setLook(look);
    setState((current) =>
      current.status === "signedIn"
        ? { status: "signedIn", session: { ...current.session, look: { ...current.session.look, chosen: look } } }
        : current,
    );
  }, []);

  // A preview refuses every change (ADR 0047), so there the choice lasts for the preview only.
  const preview = state.status === "signedIn" && state.session.previewBy !== undefined;
  const setShowEmptyPanels = useCallback(
    async (showEmpty: boolean) => {
      setState((current) =>
        current.status === "signedIn"
          ? { status: "signedIn", session: { ...current.session, showEmptyPanels: showEmpty } }
          : current,
      );

      if (!preview) {
        await api.setEmptyPanels(showEmpty);
      }
    },
    [preview],
  );

  const setOpenOnlyItem = useCallback(
    async (open: boolean) => {
      setState((current) =>
        current.status === "signedIn"
          ? { status: "signedIn", session: { ...current.session, openOnlyItem: open } }
          : current,
      );

      if (!preview) {
        await api.setOnlyItem(open);
      }
    },
    [preview],
  );

  const setPinned = useCallback(
    async (id: string, pinned: boolean) => {
      const change = (session: Session, pin: boolean): Session => {
        const others = (session.pins ?? []).filter((one) => one !== id);

        return { ...session, pins: pin ? [...others, id] : others };
      };

      setState((current) =>
        current.status === "signedIn" ? { status: "signedIn", session: change(current.session, pinned) } : current,
      );

      if (preview) {
        return;
      }

      try {
        await (pinned ? api.pinThing(id) : api.unpinThing(id));
      } catch (error) {
        setState((current) =>
          current.status === "signedIn" ? { status: "signedIn", session: change(current.session, !pinned) } : current,
        );
        throw error;
      }
    },
    [preview],
  );

  const viewAs = useCallback(async (userId: string) => {
    const session = await api.startViewAs(userId);

    setState({ status: "signedIn", session });
  }, []);

  const endViewAs = useCallback(async () => {
    await api.endViewAs();
    const session = await api.currentSession();

    setState(session ? { status: "signedIn", session } : { status: "signedOut" });
  }, []);

  const setupCompleted = useCallback(() => {
    setState({ status: "signedOut", notice: "Administrator created. Sign in to continue." });
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      state,
      signIn,
      completeSignIn,
      signOut,
      setupCompleted,
      setTimeZone,
      setLook,
      setShowEmptyPanels,
      setOpenOnlyItem,
      setPinned,
      viewAs,
      endViewAs,
    }),
    [
      state,
      signIn,
      completeSignIn,
      signOut,
      setupCompleted,
      setTimeZone,
      setLook,
      setShowEmptyPanels,
      setOpenOnlyItem,
      setPinned,
      viewAs,
      endViewAs,
    ],
  );

  return <SessionContext value={value}>{children}</SessionContext>;
}
