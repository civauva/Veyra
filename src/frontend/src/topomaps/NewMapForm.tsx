import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { api, ApiError } from "../api/client";
import { carryTime } from "../time/carryTime";
import { maxName } from "./topologyMapModel";

/** Props for {@link NewMapForm}. */
export interface NewMapFormProps {
  /** Closes the form without making a map, when it is a dialog; missing where the form stands on its own. */
  onCancel?: () => void;
  /** Asks before leaving the page, as while a draft is unsaved; leaving goes ahead when it answers true. */
  mayLeave?: () => boolean;
}

/**
 * Makes a topology map with a name and opens it in edit mode, so the person goes on to draw it.
 *
 * @param props - How to close it, and whether the page may be left.
 * @returns The form.
 */
export function NewMapForm({ onCancel, mayLeave }: NewMapFormProps) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const field = useRef<HTMLInputElement>(null);
  const asDialog = onCancel !== undefined;

  // A form opened as a dialog was asked for: the name is what the person types next.
  useEffect(() => {
    if (asDialog) {
      field.current?.focus();
    }
  }, [asDialog]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    if (name.trim().length === 0) {
      setError("A map needs a name.");

      return;
    }

    if (mayLeave && !mayLeave()) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const map = await api.createTopologyMap(name.trim());
      navigate(carryTime(`/topology/${encodeURIComponent(map.id)}?edit=1`, params));
      onCancel?.();
    } catch (failure) {
      setError(failureWords(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="tm-new" aria-label="New map" onSubmit={(event) => void submit(event)}>
      <label>
        Name
        <input
          value={name}
          maxLength={maxName}
          placeholder="Payments"
          ref={field}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button type="submit" className="tm-button primary" disabled={busy}>
        Make the map
      </button>
      {onCancel && (
        <button type="button" className="tm-button" onClick={onCancel}>
          Cancel
        </button>
      )}
      {error && (
        <p className="tm-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/**
 * A failed change in words for the person: a refusal of rights says which right it needs.
 *
 * @param failure - What was thrown.
 * @returns The words.
 */
export function failureWords(failure: unknown): string {
  if (failure instanceof ApiError && failure.status === 403) {
    return "You may not change topology maps: it needs Edit on the Topology maps area. Ask an Admin for it.";
  }

  return failure instanceof Error ? failure.message : String(failure);
}
