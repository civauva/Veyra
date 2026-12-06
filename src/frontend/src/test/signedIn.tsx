import type { ReactNode } from "react";

import type { Session } from "../api/types";
import { SessionContext, type SessionValue } from "../session/SessionContext";

/**
 * A session context for a screen's own test, with nothing but the signed-in person: the actions throw if a test
 * reaches them.
 *
 * @param session - The signed-in person.
 * @returns The context value.
 */
export function signedInValue(session: Session): SessionValue {
  const unused = () => {
    throw new Error("Not available in this test.");
  };

  return {
    state: { status: "signedIn", session },
    signIn: unused,
    completeSignIn: unused,
    signOut: unused,
    setupCompleted: unused,
    setTimeZone: unused,
    setLook: unused,
    setShowEmptyPanels: unused,
    setOpenOnlyItem: unused,
    setPinned: unused,
    viewAs: unused,
    endViewAs: unused,
  };
}

/** Props for {@link SignedIn}. */
interface SignedInProps {
  /** The signed-in person. */
  session: Session;
  /** What is rendered for them. */
  children: ReactNode;
  /** Actions the test answers itself, such as `viewAs`. */
  actions?: Partial<Omit<SessionValue, "state">>;
}

/**
 * Renders its children for a signed-in person, as the session provider would, without asking the API.
 *
 * @param props - The person, what to render, and the actions the test answers.
 * @returns The children inside the session context.
 */
export function SignedIn({ session, children, actions }: SignedInProps) {
  return <SessionContext value={{ ...signedInValue(session), ...actions }}>{children}</SessionContext>;
}
