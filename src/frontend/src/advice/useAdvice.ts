import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client";
import type { AdviceList, AdviceQuery, AdviceRow } from "../api/types";
import { useRefreshEvery } from "../app/shellContext";

/** How often the list is read again outside a shell: findings change every 15 minutes at most (ADR 0067). */
const ownRefresh = 60_000;

/** What {@link useAdvice} gives a screen. */
export interface AdviceView {
  /** The first page's answer, for its counts and things; null before the first answer. */
  list: AdviceList | null;
  /** The rows of every page read so far, in the server's order; null before the first answer. */
  rows: AdviceRow[] | null;
  /** Why the latest read failed, or null. */
  error: string | null;
  /** Whether the server has more rows after those read. */
  hasMore: boolean;
  /** Whether the next page is on its way. */
  loadingMore: boolean;
  /** Reads the next page and adds its rows. */
  loadMore(): void;
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/**
 * The Advice list for a query (ADR 0067), read again on the shell's refresh while only its first page is shown. The
 * server filters, orders, and cuts it; the next pages come by cursor.
 *
 * @param query - The filters, the order, and how many rows a page holds.
 * @returns The list.
 */
export function useAdvice(query: AdviceQuery): AdviceView {
  const key = JSON.stringify({ ...query, cursor: null });
  const refreshMs = useRefreshEvery(ownRefresh);
  const [tick, setTick] = useState(0);
  const [first, setFirst] = useState<{ key: string; list: AdviceList } | null>(null);
  const [more, setMore] = useState<{ key: string; rows: AdviceRow[]; next: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paged = more?.key === key;

  useEffect(() => {
    // Pages read after the first stay as they are, so the rows do not move under the reader.
    if (refreshMs === null || paged) {
      return undefined;
    }

    const timer = window.setInterval(() => setTick((count) => count + 1), refreshMs);

    return () => window.clearInterval(timer);
  }, [refreshMs, paged]);

  useEffect(() => {
    const controller = new AbortController();
    const asked: AdviceQuery = JSON.parse(key) as AdviceQuery;

    api.advice({ ...asked, cursor: null }, controller.signal).then(
      (list) => {
        if (!controller.signal.aborted) {
          setFirst({ key, list });
          setError(null);
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(messageOf(failure));
        }
      },
    );

    return () => controller.abort();
  }, [key, tick]);

  const list = first?.key === key ? first.list : null;
  const next = paged ? more.next : (list?.nextCursor ?? null);

  const loadMore = useCallback(() => {
    if (next === null || loadingMore) {
      return;
    }

    const asked: AdviceQuery = JSON.parse(key) as AdviceQuery;

    setLoadingMore(true);
    api.advice({ ...asked, cursor: next }).then(
      (page) => {
        setMore((current) => ({
          key,
          rows: [...(current?.key === key ? current.rows : []), ...page.rows],
          next: page.nextCursor,
        }));
        setLoadingMore(false);
      },
      (failure: unknown) => {
        setError(messageOf(failure));
        setLoadingMore(false);
      },
    );
  }, [key, next, loadingMore]);

  return {
    list,
    rows: list ? [...list.rows, ...(paged ? more.rows : [])] : null,
    error,
    hasMore: next !== null,
    loadingMore,
    loadMore,
  };
}
