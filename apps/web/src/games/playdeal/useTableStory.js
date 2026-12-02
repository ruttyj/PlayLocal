// What each MatchUpdate tells the table beyond the view: lines for the log, a big moment to
// show, and PlayDeal's own cues (F2; the shell already plays the shared ones such as
// requestOpened for the target and the turn chime).
import { useCallback, useEffect, useRef, useState } from 'react';
import { playCuesFor } from '@play/ui-kit';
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

let momentCounter = 0;

/**
 * match: this seat's MatchUpdate; ctx: the words context for match.view.
 * Returns { lines, moment, endMoment }.
 */
export function useTableStory(match, ctx) {
    const [lines, setLines] = useState([]);
    const [moment, setMoment] = useState(null);
    const previousViewRef = useRef(null);
    const ctxRef = useRef(ctx);
    ctxRef.current = ctx;

    useEffect(() => {
        const current = ctxRef.current;
        const events = match.events ?? [];
        const previousView = previousViewRef.current;
        previousViewRef.current = match.view;
        if (events.length === 0) {
            return;
        }

        const newLines = narrate(current, events);
        if (newLines.length > 0) {
            setLines((existing) => [...existing, ...newLines].slice(-LOG_LIMIT));
        }

        const found = bigMomentOf(current, events, previousView);
        if (found) {
            momentCounter += 1;
            setMoment({ ...found, id: momentCounter });
            playCuesFor([{ type: CUE_OF_MOMENT[found.kind], playerId: current.viewerId }], current.viewerId, PLAYDEAL_CUES);
        }
    }, [match.events, match.view]);

    const endMoment = useCallback(() => setMoment(null), []);
    return { lines, moment, endMoment };
}
