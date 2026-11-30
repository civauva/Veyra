import { useAdminOnly } from "./useAdminOnly";
import "./readOnly.css";

/** Props for {@link ReadOnlyNotice}. */
export interface ReadOnlyNoticeProps {
  /** A class of the look's own, to place the notice in its frame. */
  className?: string;
}

/**
 * The one line at the top of a screen only Admins change (ADR 0047), for a person who may only read it: the values
 * stay in view and the controls that would change them are gone or switched off, so this says why. During a preview
 * it says that nothing can be changed at all. For an Admin, and outside a session, it shows nothing.
 *
 * @param props - The look's own class, if any.
 * @returns The notice, or nothing.
 */
export function ReadOnlyNotice({ className }: ReadOnlyNoticeProps) {
  const { mayChange, preview } = useAdminOnly();

  if (mayChange) {
    return null;
  }

  return (
    <p className={className ? `read-only-notice ${className}` : "read-only-notice"} role="note">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
      </svg>
      {preview ? "Read-only preview — nothing can be changed." : "Only Admins change these settings."}
    </p>
  );
}
