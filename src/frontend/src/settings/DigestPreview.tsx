import { useId, useState } from "react";
import { Link } from "react-router";

import { api, ApiError } from "../api/client";
import type { DigestPreview as Preview } from "../api/types";
import { HelpTip } from "../ui/HelpTip";

/**
 * The Email section's preview of the weekly digest (VEY-101, ADR 0037): the email as it would go out now, built from
 * the last seven days with the saved settings, and the channels that receive it. Building it reads the week's alerts,
 * jobs, and storage, so it is built when the Admin asks, not when the section opens.
 *
 * @returns The panel.
 */
export function DigestPreview() {
  const headId = useId();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setBusy(true);
    setError(null);

    try {
      setPreview(await api.digestPreview());
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Veyra could not build the preview.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-card digest-preview" aria-labelledby={headId}>
      <header>
        <h3 id={headId}>Weekly digest preview</h3>
        <HelpTip label="Weekly digest preview">
          The email the weekly digest would send now, about the last seven days, with the settings as they are saved.
          Nothing is sent. Save a change first to see it here.
        </HelpTip>
      </header>
      <p>
        Once a week, Veyra emails how the week went: alerts, new issues, speed, job runs, hosts and databases, and its
        own use, to the email channels that receive it. Turn it on for a channel on{" "}
        <Link to="/notifications">Notifications</Link>.
      </p>
      <div>
        <button type="button" className="button" disabled={busy} onClick={() => void load()}>
          {busy ? "Building…" : preview ? "Build it again" : "Show the preview"}
        </button>
      </div>
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
      {preview && (
        <div className="digest-preview-email" aria-live="polite">
          <p>
            <b>{preview.subject}</b>
          </p>
          <p>
            {preview.channels.length > 0
              ? `Goes to ${preview.channels.join(", ")}.`
              : "No email channel receives it yet, so nothing goes out."}
          </p>
          <pre tabIndex={0} aria-label="The digest's text">
            {preview.body}
          </pre>
        </div>
      )}
    </section>
  );
}
