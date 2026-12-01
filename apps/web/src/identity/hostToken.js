// The host flow (docs/plans/platform/server-api.md, "Landing on ?hostToken="): the launcher opens
// the app with ?hostToken=... . The token is taken off the address bar at once (so it isn't
// shared by copying the URL or left in history) and kept in memory only, never in storage. It is
// then traded for the host cookie with POST /api/identity/host:
//   200  the caller had a name and is now the server host
//   401  the token is good but there is no guest yet: the name sheet sends it with the name
//   403  stale or wrong (the server restarted): dropped, carry on as a guest
import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { claimHost, queryKeys } from '@/api/queries.js';

const QUERY_PARAM = 'hostToken';

let pendingToken = null;
const listeners = new Set();

function setPendingToken(token) {
    pendingToken = token;
    for (const listener of listeners) {
        listener();
    }
}

function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Whether a host token is waiting for a name (re-renders when that changes). */
export function useHasPendingHostToken() {
    return useSyncExternalStore(subscribe, () => pendingToken !== null);
}

/**
 * Moves ?hostToken= from the address bar into memory. Call once at startup, before the router
 * reads the URL. Returns the token, or null.
 */
export function captureHostTokenFromUrl(location = globalThis.location, history = globalThis.history) {
    const url = new URL(location.href);
    const fromUrl = url.searchParams.get(QUERY_PARAM);
    if (fromUrl) {
        url.searchParams.delete(QUERY_PARAM);
        history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
        pendingToken = fromUrl;
    }
    return pendingToken;
}

export function getPendingHostToken() {
    return pendingToken;
}

export function clearPendingHostToken() {
    setPendingToken(null);
}

/**
 * Trades a captured host token for the host cookie once, at startup. On 401 the token stays
 * pending for the name sheet; any other answer settles it.
 */
export function useHostTokenExchange() {
    const queryClient = useQueryClient();

    useEffect(() => {
        const token = getPendingHostToken();
        if (!token) {
            return;
        }

        // Taken out of pending before the request, so a second run (React's StrictMode runs
        // effects twice in development) doesn't send it again; a 401 puts it back for the name sheet.
        clearPendingHostToken();
        claimHost(token)
            .then((identity) => {
                queryClient.setQueryData(queryKeys.identity, identity);
                queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
                toast.success('You are hosting this server');
            })
            .catch((error) => {
                if (error.status === 401) {
                    setPendingToken(token);
                    return;
                }
                toast.error('That host link has expired. Open a fresh one from the launcher.');
            });
    }, [queryClient]);
}
