import type { ReactNode } from "react";

import { hiddenMarker, isHidden } from "./hidden";
import "./hiddenValue.css";

/** Props for {@link HiddenValue}. */
export interface HiddenValueProps {
  /** An extra class, for where the value sits, such as a code block. */
  className?: string;
}

/**
 * A value the person's teams hide (ADR 0047), drawn as muted italic words behind a small lock, so it never reads as
 * the data itself. The words are plain text, so a screen reader says them.
 *
 * @param props - An extra class.
 * @returns The lock and the words.
 */
export function HiddenValue({ className }: HiddenValueProps) {
  return (
    <span className={className ? `hidden-value ${className}` : "hidden-value"}>
      <LockIcon />
      {hiddenMarker}
    </span>
  );
}

/** Props for {@link SensitiveText}. */
export interface SensitiveTextProps {
  /** The value from the server, which may be the marker of a hidden one. */
  value: string | null | undefined;
  /** What to draw when the value is shown; the value itself when left out. */
  children?: ReactNode;
  /** An extra class for the hidden value. */
  className?: string;
}

/**
 * A value that a team may hide: SQL statement text, a log message body, or a request detail (ADR 0047). When the
 * server hid it, the lock and "hidden for your teams" stand in its place; otherwise it is drawn as given.
 *
 * @param props - The value, what to draw when it is shown, and an extra class for the hidden one.
 * @returns The value, or {@link HiddenValue}.
 */
export function SensitiveText({ value, children, className }: SensitiveTextProps) {
  if (isHidden(value)) {
    return <HiddenValue className={className} />;
  }

  return <>{children ?? value}</>;
}

/** Props for {@link AttributesHiddenNote}. */
export interface AttributesHiddenNoteProps {
  /** An extra class, for the screen's own spacing. */
  className?: string;
}

/**
 * The line under a record's or a span's attributes when the person's teams hide request details (ADR 0047): the
 * server kept only the attributes that say what sent it and where it ran, and left the rest out.
 *
 * @param props - An extra class.
 * @returns The line.
 */
export function AttributesHiddenNote({ className }: AttributesHiddenNoteProps) {
  return (
    <p className={className ? `hidden-note ${className}` : "hidden-note"}>
      <LockIcon />
      Request details are hidden for your teams.
    </p>
  );
}

/** The small lock before hidden words; decorative, as the words say it. */
function LockIcon() {
  return (
    <svg
      className="hidden-lock"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
    </svg>
  );
}
