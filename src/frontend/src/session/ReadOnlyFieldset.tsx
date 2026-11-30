import type { ReactNode } from "react";

import { useAdminOnly } from "./useAdminOnly";
import "./readOnly.css";

/** Props for {@link ReadOnlyFieldset}. */
export interface ReadOnlyFieldsetProps {
  /** The controls, which keep showing their values. */
  children: ReactNode;
}

/**
 * Switches off every control inside it for a person who may only read a screen only Admins change (ADR 0047): one
 * disabled fieldset, so each input, select, switch, and button keeps its value in view but cannot change it, and the
 * keyboard skips them. It adds no box of its own. For an Admin, and outside a session, it renders its children alone,
 * so nothing changes for them. Keep question marks outside it: they would be switched off too.
 *
 * @param props - The controls.
 * @returns The controls, switched off when the person may not change them.
 */
export function ReadOnlyFieldset({ children }: ReadOnlyFieldsetProps) {
  const { mayChange } = useAdminOnly();

  if (mayChange) {
    return <>{children}</>;
  }

  return (
    <fieldset className="read-only-fieldset" disabled>
      {children}
    </fieldset>
  );
}
