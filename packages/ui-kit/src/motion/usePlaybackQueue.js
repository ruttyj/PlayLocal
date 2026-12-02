// Runs the playback queue (playback.js) on timers for a live table: each new MatchUpdate's
// events become steps (the game plans them), which play one at a time; arriving cards stay
// hidden until their step lands, and the table can hold records back until their beat.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    MAX_BACKLOG,
    enqueueSteps,
    finishStep,
    hiddenCardIds,
    initialPlayback,
    isIdle,
    landStep,
    pendingSteps,
    resume,
    shownRecord,
    skipToEnd,
    startNextStep,
} from './playback.js';

// When a step's cards have finished their flight and show in place (ms after it starts):
// a physical flight (MOTION_PRESETS.physical) plus a little settle.
export const LAND_MS = 380;

function isPageHidden() {
    return typeof document !== 'undefined' && document.hidden;
}

/**
 * Queues every new MatchUpdate's steps. A layout effect, so the cards an update brings are
 * hidden before they are ever drawn in place.
 */
function useQueueUpdates(match, setState, optionsRef) {
    const previousRef = useRef(null);

    useLayoutEffect(() => {
        const previous = previousRef.current;
        previousRef.current = match;
        if (!match) {
            return;
        }

        const isNewMatch = previous?.matchId !== match.matchId;
        if (isNewMatch) {
            setState({ ...initialPlayback(), commandCount: match.commandCount ?? null });
            return;
        }
        // An update for a command already played (the same update delivered again) must not
        // replay its events; a snapshot (a reconnect) has none to replay.
        const isNewCommand = (match.commandCount ?? 0) > (previous.commandCount ?? 0);
        if (!isNewCommand) {
            return;
        }

        const { planSteps, recordsOf, maxBacklog } = optionsRef.current;
        let steps = [];
        if (match.events?.length > 0) {
            steps = planSteps(match, previous);
        }
        const previousRecords = recordsOf?.(previous);
        setState((state) => {
            const next = enqueueSteps(state, steps, { previousRecords, commandCount: match.commandCount, maxBacklog });
            // Timers crawl in a background tab: don't replay what nobody watched.
            if (isPageHidden()) {
                return skipToEnd(next);
            }
            return next;
        });
    }, [match, setState, optionsRef]);
}

/** Starts, lands and finishes steps on timers. */
function useStepTimers(state, setState, optionsRef) {
    const { current, landed, queue, pausedOn } = state;
    const { reduced } = optionsRef.current;

    useEffect(() => {
        if (!current) {
            if (queue.length > 0 && pausedOn === null) {
                setState(startNextStep);
            }
            return undefined;
        }

        const { holdFor, landMs } = optionsRef.current;
        const landAfter = reduced ? 0 : landMs;
        if (!landed) {
            const timer = setTimeout(() => setState(landStep), landAfter);
            return () => clearTimeout(timer);
        }

        let rest = holdFor(current, { reduced });
        if ((current.arrivingCardIds?.length ?? 0) > 0) {
            rest = Math.max(0, rest - landAfter);
        }
        const timer = setTimeout(() => setState(finishStep), rest);
        return () => clearTimeout(timer);
    }, [current, landed, queue.length, pausedOn, reduced, setState, optionsRef]);
}

/**
 * Tells the shell how far the table has played (MatchScreen's onPlayedThrough), so the results
 * can wait for the final moment.
 */
function useReportPlayedThrough(state, onPlayedThrough) {
    const idle = isIdle(state);
    const { commandCount } = state;
    useEffect(() => {
        if (idle && commandCount !== null) {
            onPlayedThrough?.(commandCount);
        }
        // Reported when playback catches up, not on every new callback identity.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [idle, commandCount]);
}

/**
 * The playback for a live table.
 *   match            the MatchUpdate (matchId, commandCount, events, view)
 *   options:
 *     planSteps(match, previousMatch)  -> steps (playback.js) for a new update with events
 *     holdFor(step, { reduced })       -> how long the step plays, in ms
 *     recordsOf?(previousMatch)        -> Map key -> record the steps' `holds` refer to
 *     reduced                          the viewer's reduced-motion setting: steps don't wait
 *                                      for flights to land
 *     onStepStart?(step)               once per step as it starts (cues)
 *     onPlayedThrough?(commandCount)   when playback has caught up with that update
 *     landMs, maxBacklog               override LAND_MS / MAX_BACKLOG
 * Returns {
 *   current          the step playing now, or null
 *   landed           whether its cards have arrived
 *   hidden           Set of card ids not to draw yet
 *   pausedOn         the pause value playback waits on (a step's `pause`), or null
 *   resume()         goes on after a pause
 *   shown(key, live) the record to draw for key now
 *   pending          the current step and the queued ones
 *   isIdle           nothing playing or waiting
 * }
 */
export function usePlaybackQueue(match, options) {
    const [state, setState] = useState(initialPlayback);
    const optionsRef = useRef(options);
    optionsRef.current = { landMs: LAND_MS, maxBacklog: MAX_BACKLOG, ...options };

    useQueueUpdates(match, setState, optionsRef);
    useStepTimers(state, setState, optionsRef);
    useReportPlayedThrough(state, options.onPlayedThrough);

    const currentSeq = state.current?.seq;
    useEffect(() => {
        if (state.current) {
            optionsRef.current.onStepStart?.(state.current);
        }
        // Once per step: the seq names it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentSeq]);

    const hidden = useMemo(() => hiddenCardIds(state), [state]);
    const shown = useCallback((key, liveRecord) => shownRecord(state, key, liveRecord), [state]);
    const resumePlayback = useCallback(() => setState(resume), []);

    return {
        current: state.current,
        landed: state.landed,
        hidden,
        pausedOn: state.pausedOn,
        resume: resumePlayback,
        shown,
        pending: pendingSteps(state),
        isIdle: isIdle(state),
    };
}
