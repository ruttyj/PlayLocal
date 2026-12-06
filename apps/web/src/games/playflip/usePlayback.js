// PlayFlip's playback on ui-kit's queue (usePlaybackQueue): each update's events planned into
// beats (playback.js), the players they change held back until their beat, and the round
// summary as the pause the queue waits on.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { usePlaybackQueue } from '@play/ui-kit';
import { collectCardKeys, roundSummaryFrom } from './model.js';
import { finishingRound, holdFor, planSteps } from './playback.js';
import { playStepCues } from './cues.js';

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

function playersById(view) {
    const byId = new Map();
    for (const player of view?.players ?? []) {
        byId.set(player.playerId, player);
    }
    return byId;
}

/**
 * Remembers every card id -> key seen this match (events name cards by id only). A layout effect
 * declared before the queue's, so an update's cards are known before its steps are planned.
 */
function useCardKeys(match) {
    const cardKeys = useMemo(() => new Map(), []);
    const matchIdRef = useRef(null);

    useLayoutEffect(() => {
        if (matchIdRef.current !== match.matchId) {
            matchIdRef.current = match.matchId;
            cardKeys.clear();
        }
        collectCardKeys(match.view, cardKeys);
    }, [match, cardKeys]);

    return cardKeys;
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
 * onPlayedThrough(commandCount) is the shell's: called once an update has been played back.
 */
export function usePlayback(match, { reduced, viewerId, onPlayedThrough }) {
    const cardKeys = useCardKeys(match);

    const playback = usePlaybackQueue(match, {
        planSteps: (update, previous) => {
            const summary = roundSummaryFrom(update.events, cardKeys, update.view.options?.targetScore);
            return planSteps(update.events, { summary, finishedRound: finishedRoundOf(summary, previous.view) });
        },
        recordsOf: (previous) => playersById(previous.view),
        holdFor: (step, options) => holdFor(step, { ...options, viewerId }),
        reduced,
        onStepStart: (step) => playStepCues(step, viewerId),
        onPlayedThrough,
    });

    return {
        current: playback.current,
        summary: playback.pausedOn,
        finishing: finishingRound(playback.pending),
        hidden: playback.hidden,
        shown: (viewPlayer) => playback.shown(viewPlayer.playerId, viewPlayer),
        dismissSummary: playback.resume,
        cardKeys,
    };
}
