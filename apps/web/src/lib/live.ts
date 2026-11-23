'use client';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect } from 'react';
import { API_URL } from './api';

const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 60_000;

/**
 * Keeps cached queries under `scope` current from a server event stream.
 * Events only say which case changed, so the queries refetch through the
 * normal endpoints. Everything in scope refetches on each (re)connect, which
 * picks up anything that changed while the stream was down.
 */
export function useLiveUpdates(path: string, scope: QueryKey) {
  const client = useQueryClient();
  const scopeKey = JSON.stringify(scope);

  useEffect(() => {
    const queryKey = JSON.parse(scopeKey) as QueryKey;
    const refresh = () => void client.invalidateQueries({ queryKey });
    let source: EventSource | null = null;
    let retryTimer: number | undefined;
    let delay = FIRST_RETRY_MS;

    const connect = () => {
      source = new EventSource(`${API_URL}${path}`, { withCredentials: true });
      source.addEventListener('ready', () => {
        delay = FIRST_RETRY_MS;
        refresh();
      });
      source.addEventListener('case.changed', refresh);
      source.addEventListener('error', () => {
        // EventSource reconnects by itself after a dropped connection, but gives
        // up after an HTTP error such as a 503 during a restart. Retry those here.
        if (source?.readyState !== EventSource.CLOSED) return;
        source.close();
        retryTimer = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      });
    };

    connect();
    return () => {
      window.clearTimeout(retryTimer);
      source?.close();
    };
  }, [client, path, scopeKey]);
}

/** Mount once inside a signed-in layout to keep that area's case data live. */
export function LiveUpdates({ path, scope }: { path: string; scope: QueryKey }) {
  useLiveUpdates(path, scope);
  return null;
}
