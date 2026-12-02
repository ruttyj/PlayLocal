// What each MatchUpdate tells the table beyond the view: lines for the log, and the big moments
// (a win, a Hostile Takeover, a completed set, a Nope) with PlayDeal's own cues (F2; the shell
// already plays the shared ones such as requestOpened for the target and the turn chime).
//
// Moments play one after another through ui-kit's playback queue, each for its own time, so two
// quick moments don't cut each other off and the shell knows when the last one (the win) has
// played before it shows the results.
import { useEffect, useRef, useState } from 'react';
import { playCuesFor, useIsMotionReduced, usePlaybackQueue } from '@play/ui-kit';
import { bigMomentOf, narrate } from './model/narrate.js';

const LOG_LIMIT = 80;

// PlayDeal's rows for the cue table. Each moment is played as a made-up event of its kind.
export const PLAYDEAL_CUES = {
    pdWin: { who: 'all', haptic: [30, 60, 30, 60, 80], sound: 'fanfare' },
    pdTakeover: { who: 'all', haptic: [60, 40, 60], sound: 'alert' },
    pdSet: { who: 'all', haptic: [20, 40, 20], sound: 'chime' },
    pdNope: { who: 'all', haptic: [15, 30, 15], sound: 'thud' },
};

const CUE_OF_MOMENT = { win: 'pdWin', takeover: 'pdTakeover', set: 'pdSet', nope: 'pdNope' };

// How long each kind of moment stays up, in ms; under reduced motion only long enough to read.
const MOMENT_MS = { win: 2600, takeover: 2000, set: 1700, nope: 1000 };
const DEFAULT_MOMENT_MS = 1500;
const REDUCED_MOMENT_MS = 1100;

function momentHold(step, { reduced }) {
    const hold = MOMENT_MS[step.moment.kind] ?? DEFAULT_MOMENT_MS;
    if (reduced) {
        return Math.min(hold, REDUCED_MOMENT_MS);
    }
    return hold;
}

/** Appends each new update's log lines (an update delivered again adds nothing). */
function useLogLines(match, ctxRef) {
    const [lines, setLines] = useState([]);
    const lastCommandRef = useRef(match.commandCount);

    useEffect(() => {
        const isNewCommand = match.commandCount > lastCommandRef.current;
        lastCommandRef.current = Math.max(lastCommandRef.current, match.commandCount);
        if (!isNewCommand || !match.events?.length) {
            return;
        }

        const newLines = narrate(ctxRef.current, match.events);
        if (newLines.length > 0) {
            setLines((existing) => [...existing, ...newLines].slice(-LOG_LIMIT));
        }
    }, [match, ctxRef]);

    return lines;
}

/**
 * match: this seat's MatchUpdate; ctx: the words context for match.view;
 * onPlayedThrough: the shell's (see the Table contract).
 * Returns { lines, moment } where moment is { key, kind, title, detail?, tone? } or null.
 */
export function useTableStory(match, ctx, onPlayedThrough) {
    const ctxRef = useRef(ctx);
    ctxRef.current = ctx;
    const reduced = useIsMotionReduced();
    const lines = useLogLines(match, ctxRef);

    const playback = usePlaybackQueue(match, {
        planSteps: (update, previous) => {
            const moment = bigMomentOf(ctxRef.current, update.events, previous.view);
            if (!moment) {
                return [];
            }
            return [{ moment }];
        },
        holdFor: momentHold,
        reduced,
        onStepStart: (step) => {
            const viewerId = ctxRef.current.viewerId;
            playCuesFor([{ type: CUE_OF_MOMENT[step.moment.kind], playerId: viewerId }], viewerId, PLAYDEAL_CUES);
        },
        onPlayedThrough,
    });

    let moment = null;
    if (playback.current) {
        moment = { ...playback.current.moment, key: playback.current.seq };
    }
    return { lines, moment };
}
