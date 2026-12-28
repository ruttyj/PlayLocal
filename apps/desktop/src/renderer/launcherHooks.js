// React hooks over window.launcher (src/preload/preload.cjs). Each one subscribes to a push from
// the main process and fills the gap before the first push with the matching get call.
import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from './errorMessage.js';
import { isSessionRunning } from './hostingStatus.js';

export const COPIED_MS = 2000;

/** What a "Copy link" button says in each state of useCopyState. */
export const COPY_LABELS = {
    idle: 'Copy link',
    copied: 'Copied',
    failed: "Couldn't copy",
};

// --- Shared --------------------------------------------------------------------------------

/**
 * Keeps the latest value of a main-process push. A value pushed while `get` is in flight is
 * newer, so the reply only fills a gap.
 * @param {() => Promise<any>} get
 * @param {(callback: (value: any) => void) => () => void} subscribe
 * @param {any} initial
 */
function usePushedValue(get, subscribe, initial) {
    const [value, setValue] = useState({ received: false, current: initial });

    useEffect(() => {
        let isSubscribed = true;
        const unsubscribe = subscribe((next) => {
            setValue({ received: true, current: next });
        });

        get().then((first) => {
            if (!isSubscribed) {
                return;
            }
            setValue((existing) => {
                if (existing.received) {
                    return existing;
                }
                return { received: true, current: first };
            });
        });

        return () => {
            isSubscribed = false;
            unsubscribe();
        };
    }, [get, subscribe]);

    return value.current;
}

// --- Hosting -------------------------------------------------------------------------------

/**
 * Runs Start, Retry or Stop and shows the snapshot it resolves with. A broken IPC channel can
 * still reject, so every action turns a rejection into the message the page shows.
 * @param {{ action: () => Promise<any>, failure: string, setSnapshot: (snapshot: any) => void,
 *   setActionError: (message: string | null) => void }} context
 */
async function runSessionAction({ action, failure, setSnapshot, setActionError }) {
    setActionError(null);
    try {
        setSnapshot(await action());
    } catch (error) {
        setActionError(`${failure}: ${errorMessage(error)}`);
    }
}

/**
 * The hosting session: the latest snapshot (null until the first arrives), the last link change
 * while hosting, the Start/Stop/Retry actions and why the last of them failed.
 * @param {any} launcher  window.launcher
 */
export function useHostingSession(launcher) {
    const [snapshot, setSnapshot] = useState(null);
    const [urlChange, setUrlChange] = useState(null);
    const [actionError, setActionError] = useState(null);

    useEffect(() => {
        let isSubscribed = true;

        const unsubscribeState = launcher.onState((next) => {
            setSnapshot(next);
            // A session that has stopped no longer has a link to rescan.
            if (!isSessionRunning(next.status)) {
                setUrlChange(null);
            }
        });
        const unsubscribeUrl = launcher.onUrlChanged((change) => {
            setUrlChange(change);
        });

        launcher.getState().then((initial) => {
            if (isSubscribed) {
                setSnapshot((current) => current ?? initial);
            }
        });

        return () => {
            isSubscribed = false;
            unsubscribeState();
            unsubscribeUrl();
        };
    }, [launcher]);

    const start = useCallback(() => runSessionAction({
        action: () => launcher.start(),
        failure: "Couldn't start hosting",
        setSnapshot,
        setActionError,
    }), [launcher]);

    const retry = useCallback(() => runSessionAction({
        action: () => launcher.retry(),
        failure: "Couldn't retry",
        setSnapshot,
        setActionError,
    }), [launcher]);

    const stop = useCallback(() => runSessionAction({
        action: () => launcher.stop(),
        failure: "Couldn't stop hosting",
        setSnapshot,
        setActionError,
    }), [launcher]);

    const dismissUrlChange = useCallback(() => setUrlChange(null), []);

    return { snapshot, urlChange, actionError, start, stop, retry, dismissUrlChange };
}

/**
 * The running server's open rooms, or null while it isn't running.
 * @param {any} launcher
 */
export function useRooms(launcher) {
    const get = useCallback(() => launcher.getRooms(), [launcher]);
    const subscribe = useCallback((callback) => launcher.onRooms(callback), [launcher]);
    return usePushedValue(get, subscribe, null);
}

/**
 * The in-app updater's status (src/main/appUpdater.js), null until it arrives.
 * @param {any} launcher
 */
export function useUpdateStatus(launcher) {
    const get = useCallback(() => launcher.getUpdateStatus(), [launcher]);
    const subscribe = useCallback((callback) => launcher.onUpdateStatus(callback), [launcher]);
    return usePushedValue(get, subscribe, null);
}

// --- Actions -------------------------------------------------------------------------------

/**
 * Runs a request that resolves `{ ok, error }` (or rejects) and keeps the error to show.
 * @returns {{ error: string | null, run: (request: () => Promise<any>) => Promise<void> }}
 */
export function useRequestError() {
    const [error, setError] = useState(null);

    const run = useCallback(async (request) => {
        setError(null);
        try {
            const result = await request();
            if (result && result.ok === false) {
                setError(result.error);
            }
        } catch (requestError) {
            setError(errorMessage(requestError));
        }
    }, []);

    return { error, run };
}

/**
 * Copies text to the clipboard and remembers how it went for COPIED_MS, then goes back to idle.
 * @returns {{ state: 'idle' | 'copied' | 'failed', copy: (text: string) => Promise<void> }}
 */
export function useCopyState() {
    const [state, setState] = useState('idle');

    useEffect(() => {
        if (state === 'idle') {
            return undefined;
        }
        const timer = setTimeout(() => setState('idle'), COPIED_MS);
        return () => clearTimeout(timer);
    }, [state]);

    const copy = useCallback(async (text) => {
        try {
            await navigator.clipboard.writeText(text);
            setState('copied');
        } catch {
            setState('failed');
        }
    }, []);

    return { state, copy };
}
