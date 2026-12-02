// Runs the playback reducer (playback.js) on timers for the live table: queues each update's
// events as steps, plays them one beat at a time, and pauses on the round summary.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { collectCardKeys, roundSummaryFrom } from './model.js';
import {
    LAND_MS,
    dismissSummary,
    enqueueSteps,
    finishStep,
    finishingRound,
    hiddenCardIds,
    holdFor,
    initialPlayback,
    landStep,
    planSteps,
    shownPlayer,
    skipToEnd,
    startNextStep,
} from './playback.js';
import { playStepCues } from './cues.js';

function isPageHidden() {
    return typeof document !== 'undefined' && document.hidden;
}

// The round that just ended, as the table keeps drawing it while its last beats play.
function finishedRoundOf(summary, previousView) {
    if (!summary) {
        return null;
    }
    const lines = {};
    for (const row of summary.rows) {
        lines[row.playerId] = row.cards;
    }
    return { round: summary.round, dealerId: previousView.round?.dealerId, lines };
}

/**
 * Queues every new MatchUpdate's events. Runs before paint (a layout effect) so the cards an
 * update brings are hidden before they are ever drawn in place.
 */
function useQueueUpdates(match, setState, cardKeys) {
    const previousRef = useRef({ matchId: null, view: null, commandCount: -1 });

    useLayoutEffect(() => {
        const previous = previousRef.current;
        previousRef.current = { matchId: match.matchId, view: match.view, commandCount: match.commandCount };
        collectCardKeys(match.view, cardKeys);

        const isNewMatch = previous.matchId !== match.matchId;
        if (isNewMatch) {
            cardKeys.clear();
            collectCardKeys(match.view, cardKeys);
            setState(initialPlayback());
            return;
        }
        // A snapshot (a reconnect, the first update) has no events to replay, and an update for
        // a command already played (the same update delivered again) must not replay its events.
        const isNewCommand = match.commandCount > previous.commandCount;
        if (!previous.view || match.events.length === 0 || !isNewCommand) {
            return;
        }

        const summary = roundSummaryFrom(match.events, previous.view, cardKeys, match.view.options?.targetScore);
        const steps = planSteps(match.events, { summary, finishedRound: finishedRoundOf(summary, previous.view) });
        setState((state) => {
            const next = enqueueSteps(state, steps, previous.view.players);
            // Timers crawl in a background tab: don't replay what nobody watched.
            if (isPageHidden()) {
                return skipToEnd(next);
            }
            return next;
        });
    }, [match, setState, cardKeys]);
}

/** Starts, lands and finishes steps on timers. */
function useStepTimers(state, setState, reduced) {
    const { current, landed, queue, summary } = state;

    useEffect(() => {
        if (!current) {
            if (queue.length > 0 && !summary) {
                setState(startNextStep);
            }
            return undefined;
        }

        const hasArrivals = current.arrivingCardIds.length > 0;
        const landAfter = reduced ? 0 : LAND_MS;
        if (!landed) {
            const timer = setTimeout(() => setState(landStep), landAfter);
            return () => clearTimeout(timer);
        }

        let rest = holdFor(current, { reduced });
        if (hasArrivals) {
            rest = Math.max(0, rest - landAfter);
        }
        const timer = setTimeout(() => setState(finishStep), rest);
        return () => clearTimeout(timer);
    }, [current, landed, queue.length, summary, reduced, setState]);
}

/**
 * The playback for a live table. Returns {
 *   current        the step playing now (its moment, its flight events), or null
 *   summary        the round summary to show, or null
 *   finishing      the round still being played back after the view dealt the next one
 *                  ({ round, dealerId, lines }), or null (playback.finishingRound)
 *   hidden         Set of card ids not to draw yet
 *   shown(player)  the view.players record to draw for a player right now
 *   dismissSummary()
 *   cardKeys       Map card id -> key of every card seen this match
 * }
 */
export function usePlayback(match, { reduced, viewerId }) {
    const [state, setState] = useState(initialPlayback);
    const cardKeys = useMemo(() => new Map(), []);

    useQueueUpdates(match, setState, cardKeys);
    useStepTimers(state, setState, reduced);

    const currentSeq = state.current?.seq;
    useEffect(() => {
        if (state.current) {
            playStepCues(state.current.events, viewerId);
        }
        // Once per step: the seq names it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentSeq]);

    const hidden = useMemo(() => hiddenCardIds(state), [state]);
    const shown = useCallback((viewPlayer) => shownPlayer(state, viewPlayer), [state]);
    const closeSummary = useCallback(() => setState(dismissSummary), []);

    const finishing = finishingRound(state);
    return { current: state.current, summary: state.summary, finishing, hidden, shown, dismissSummary: closeSummary, cardKeys };
}
