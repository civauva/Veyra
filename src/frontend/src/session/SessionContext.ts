import { createContext } from "react";

import type { LookId } from "../api/looks";
import type { Session, SignInNext } from "../api/types";

/** Where the person stands when the app starts or after a sign-in, sign-out, or setup. */
export type SessionState =
  | { status: "loading" }
  | { status: "setup" }
  | { status: "signedOut"; notice?: string }
  | { status: "signedIn"; session: Session }
  | { status: "error"; message: string };

/** What the session context offers to screens. */
export interface SessionValue {
  /** The current state. */
  state: SessionState;
  /**
   * The password step of signing in; throws an ApiError the form can show. Resolves to `null` when the session
   * started, or to the step that comes next (ADR 0011).
   */
  signIn(email: string, password: string): Promise<SignInNext | null>;
  /** Starts the session that a later sign-in step, such as the code, returned. */
  completeSignIn(session: Session): void;
  /** Signs out and returns to the sign-in screen. */
  signOut(): Promise<void>;
  /** Moves from first-run setup to sign-in, with a confirmation for the person. */
  setupCompleted(): void;
  /**
   * Keeps the time zone every screen shows times in (VEY-22); throws an ApiError the form can show.
   *
   * @param timeZone - An IANA name, or null to use the browser's zone again.
   */
  setTimeZone(timeZone: string | null): Promise<void>;
  /**
   * Keeps the look the person picked (VEY-71); throws an ApiError the form can show.
   *
   * @param look - The look, or null for the instance's default.
   */
  setLook(look: LookId | null): Promise<void>;
  /**
   * Hides the panels that have nothing in the range, or shows them all, on every dashboard (ADR 0054). The session
   * changes at once; the account keeps the choice, except during View as, when it lasts for the preview.
   *
   * @param showEmpty - True to show every panel, false to hide the empty ones.
   */
  setShowEmptyPanels(showEmpty: boolean): Promise<void>;
  /**
   * Opens the only item of a list opened from the menu directly, or lists it (VEY-202). The session changes at once;
   * the account keeps the choice, except during View as, when it lasts for the preview.
   *
   * @param open - True to open the only item, false to list it.
   */
  setOpenOnlyItem(open: boolean): Promise<void>;
  /**
   * Pins a thing to the person's menu, or takes it off (ADR 0058). The menu changes at once and goes back if the
   * server refuses, as it does an eleventh pin; the ApiError is thrown for the page to say why. During View as the pins
   * last for the preview.
   *
   * @param id - The thing's id, `kind:environment:name`.
   * @param pinned - True to pin it, false to take it off.
   */
  setPinned(id: string, pinned: boolean): Promise<void>;
  /**
   * Starts a read-only preview as another person (ADR 0047): the session becomes theirs, so the whole app renders as
   * they see it. Throws an ApiError the screen can show.
   *
   * @param userId - The person to view as.
   */
  viewAs(userId: string): Promise<void>;
  /** Ends the preview and reads the Admin's own session again. */
  endViewAs(): Promise<void>;
}

/** The session context. Use {@link useSession} to read it. */
export const SessionContext = createContext<SessionValue | null>(null);
