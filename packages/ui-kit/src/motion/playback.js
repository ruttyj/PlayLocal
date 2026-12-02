// The event playback queue (F1 "update the view after landing"), pure. A MatchUpdate arrives with
// the view already moved on, so a table plays its events back as a queue of steps: each step
// plays for a while, the cards it brings stay hidden until it lands, and the records it changes
// (a player's score, a line's status) keep showing how they were until their last step has
// played. usePlaybackQueue runs this reducer on timers; the game decides what the steps are.
//
// A step, as the game plans it (any other fields are the game's own and are kept):
// {
//   arrivingCardIds?  card ids it brings onto the table: hidden until it lands
//   holds?            keys of records it changes (player ids, say): until the last queued step
//                     holding a key has finished, shownRecord gives that key's record as it was
//                     before the batch
//   patch?            { key: { field: value } } merged into those held records when the step
//                     starts, so a change can show on its beat ('busted' as the bust plays)
//   pause?            any value: once the step finishes, playback pauses on it (a round
//                     summary waiting for the player) until resume()
// }
// Queued, a step also gets `seq`, increasing across batches.
//
// state: {
//   queue          steps waiting to play
//   current        the step playing now, or null
//   landed         whether the current step's cards have arrived
//   held           Map key -> the record to keep showing
//   releaseAt      Map key -> the seq of the last queued step holding it
//   nextSeq        the seq the next queued step gets
//   pausedOn       the pause value playback waits on, or null
//   commandCount   the newest command whose events have been queued (or skipped), or null
// }

// More queued steps than this (a tab that was in the background, a burst of moves) and the
// queue skips to the end rather than replaying them all.
export const MAX_BACKLOG = 30;

export function initialPlayback() {
    return {
        queue: [],
        current: null,
        landed: false,
        held: new Map(),
        releaseAt: new Map(),
        nextSeq: 1,
        pausedOn: null,
        commandCount: null,
    };
}

// --- Queueing -------------------------------------------------------------------------

function recordOf(records, key) {
    if (records instanceof Map) {
        return records.get(key);
    }
    return records?.[key];
}

/**
 * Queues a batch's steps.
 *   previousRecords  Map (or object) key -> record from before the batch; the keys a step holds
 *                    keep showing these until their last step has played
 *   commandCount     the update's commandCount, so isIdle can tell the batch has been played
 */
export function enqueueSteps(state, steps, { previousRecords, commandCount = null, maxBacklog = MAX_BACKLOG } = {}) {
    const held = new Map(state.held);
    const releaseAt = new Map(state.releaseAt);
    let nextSeq = state.nextSeq;
    const queued = [];

    for (const step of steps) {
        const seq = nextSeq;
        nextSeq += 1;
        for (const key of step.holds ?? []) {
            const previous = recordOf(previousRecords, key);
            if (!held.has(key) && previous !== undefined) {
                held.set(key, previous);
            }
            releaseAt.set(key, seq);
        }
        queued.push({ ...step, seq });
    }

    const next = { ...state, queue: [...state.queue, ...queued], held, releaseAt, nextSeq };
    if (commandCount !== null) {
        next.commandCount = commandCount;
    }
    if (next.queue.length > maxBacklog) {
        return skipToEnd(next);
    }
    return next;
}

// --- Playing --------------------------------------------------------------------------

function applyPatch(held, patch) {
    if (!patch) {
        return held;
    }

    const next = new Map(held);
    for (const [key, changes] of Object.entries(patch)) {
        // Object keys are strings; held keys may be numbers (seats).
        const heldKey = next.has(key) ? key : Number(key);
        if (next.has(heldKey)) {
            next.set(heldKey, { ...next.get(heldKey), ...changes });
        }
    }
    return next;
}

function hasArrivals(step) {
    return (step.arrivingCardIds?.length ?? 0) > 0;
}

/** Starts the next queued step, unless one is playing or playback is paused. */
export function startNextStep(state) {
    if (state.current || state.pausedOn !== null || state.queue.length === 0) {
        return state;
    }

    const [current, ...queue] = state.queue;
    return { ...state, current, queue, held: applyPatch(state.held, current.patch), landed: !hasArrivals(current) };
}

/** The current step's cards have arrived. */
export function landStep(state) {
    if (!state.current) {
        return state;
    }
    return { ...state, landed: true };
}

function releaseUpTo(state, seq) {
    const held = new Map(state.held);
    const releaseAt = new Map(state.releaseAt);
    for (const [key, lastSeq] of state.releaseAt) {
        if (lastSeq <= seq) {
            held.delete(key);
            releaseAt.delete(key);
        }
    }
    return { held, releaseAt };
}

/** Ends the current step: releases the records it was the last change for, pauses on its pause. */
export function finishStep(state) {
    if (!state.current) {
        return state;
    }

    const released = releaseUpTo(state, state.current.seq);
    let pausedOn = state.pausedOn;
    if (state.current.pause !== undefined && state.current.pause !== null) {
        pausedOn = state.current.pause;
    }
    return { ...state, ...released, current: null, landed: false, pausedOn };
}

/** Lets playback go on after a pause (the player closed the round summary). */
export function resume(state) {
    return { ...state, pausedOn: null };
}

/**
 * Drops everything still to play and shows the view as it is. The latest pause among the skipped
 * steps is kept, so a player coming back still sees (say) how the last round went.
 */
export function skipToEnd(state) {
    let pausedOn = state.pausedOn;
    for (const step of [state.current, ...state.queue]) {
        if (step && step.pause !== undefined && step.pause !== null) {
            pausedOn = step.pause;
        }
    }
    return { ...initialPlayback(), nextSeq: state.nextSeq, pausedOn, commandCount: state.commandCount };
}

// --- Reading ------------------------------------------------------------------------------

/** The ids of cards in the view that aren't shown yet: their step hasn't landed. */
export function hiddenCardIds(state) {
    const hidden = new Set();
    for (const step of state.queue) {
        for (const cardId of step.arrivingCardIds ?? []) {
            hidden.add(cardId);
        }
    }
    if (state.current && !state.landed) {
        for (const cardId of state.current.arrivingCardIds ?? []) {
            hidden.add(cardId);
        }
    }
    return hidden;
}

/** The record to draw for `key`: the held one while its steps still play, else `liveRecord`. */
export function shownRecord(state, key, liveRecord) {
    if (state.held.has(key)) {
        return state.held.get(key);
    }
    return liveRecord;
}

/** Nothing is playing or waiting to play (a pause, with nothing queued behind it, is idle). */
export function isIdle(state) {
    return state.current === null && state.queue.length === 0;
}

/** The step playing now and those queued after it, in order. */
export function pendingSteps(state) {
    if (!state.current) {
        return state.queue;
    }
    return [state.current, ...state.queue];
}
