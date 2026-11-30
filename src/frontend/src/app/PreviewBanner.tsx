import { useLayoutEffect, useState } from "react";
import { useNavigate } from "react-router";

import type { Session } from "../api/types";
import { useSession } from "../session/useSession";
import "./preview.css";

/** Props for {@link PreviewBanner}. */
export interface PreviewBannerProps {
  /** The session of the person previewed, with the Admin in `previewBy`. */
  session: Session;
}

/**
 * The band across the top of every screen while an Admin views Veyra as someone else (ADR 0047, approved mockup 4):
 * whose eyes, their teams, that it is a read-only preview, the Admin, and Exit preview, which ends it and returns to
 * the person's page under Users. While it shows, it marks the page so each look's frame leaves room for it.
 *
 * @param props - The session previewed.
 * @returns The band.
 */
export function PreviewBanner({ session }: PreviewBannerProps) {
  const { endViewAs } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const teams = session.access?.teams ?? [];

  // Set before the frame paints, so it never draws under the band.
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-preview", "");

    return () => document.documentElement.removeAttribute("data-preview");
  }, []);

  async function exit() {
    const person = session.id;
    setBusy(true);
    setError(null);

    try {
      await endViewAs();
      void navigate(`/users/people/${encodeURIComponent(person)}`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  }

  return (
    <div className="preview-bar" role="region" aria-label="Preview">
      <span className="preview-eye" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      </span>
      <p className="preview-words">
        <b>Viewing as {session.displayName}</b>
        <span className="preview-more">
          {teams.length > 0 ? ` · ${teams.join(", ")}` : " · no team"} · read-only preview — what they see, nothing more
        </span>
      </p>
      {error && (
        <span className="preview-error" role="alert">
          {error}
        </span>
      )}
      <span className="preview-admin">{session.previewBy?.displayName}, Admin</span>
      <button type="button" className="preview-exit" disabled={busy} onClick={() => void exit()}>
        <span aria-hidden="true">×</span> Exit preview
      </button>
    </div>
  );
}
