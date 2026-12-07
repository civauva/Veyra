import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { LineInsight, LogEntry } from "../api/types";

/** The answer for one line, remembered with the line it answers. */
interface Answer {
  /** The line's ID. */
  id: number;
  /** What Veyra knows; null when the read failed, so the card shows what the line carries alone. */
  insight: LineInsight | null;
}

/** What {@link useLineInsight} gives an opened line. */
export interface LineInsightState {
  /** What Veyra knows about the line; null while it is read or when it could not be. */
  insight: LineInsight | null;
  /** Whether the read is still running. */
  loading: boolean;
}

/**
 * What Veyra knows about an opened log line beyond what it carries (ADR 0062): what its error means, the deadlock it
 * lost, and how often lines like it came. The server reads it (`GET /api/v1/logs/line?at=…&id=…`); a line whose
 * message the person's teams hide gets neither part.
 *
 * @param entry - The opened line.
 * @returns The insight, and whether it is still read.
 */
export function useLineInsight(entry: LogEntry): LineInsightState {
  const { id, timestamp } = entry;
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    api.logLine(timestamp, id, controller.signal).then(
      (insight) => {
        if (!controller.signal.aborted) {
          setAnswer({ id, insight });
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setAnswer({ id, insight: null });
        }
      },
    );

    return () => controller.abort();
  }, [id, timestamp]);

  return answer && answer.id === id ? { insight: answer.insight, loading: false } : { insight: null, loading: true };
}
