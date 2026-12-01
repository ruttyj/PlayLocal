import { describe, expect, it } from 'vitest';
import {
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
} from '../../src/games/playflip/playback.js';
import { moved, viewPlayer } from './fixtures.js';

const phase = (playerId) => ({ type: 'phaseChanged', playerId, phase: 'turn' });

describe('planSteps', () => {
    it('makes one beat per draw, with the bust in the beat that caused it', () => {
        const steps = planSteps([moved(5, 'deck', 'line:2'), { type: 'playerBusted', playerId: 2, cardId: 5 }, phase(3)]);
        expect(steps).toHaveLength(1);
        expect(steps[0]).toMatchObject({ kind: 'draw', arrivingCardIds: [5], playerIds: [2] });
        expect(steps[0].moment.type).toBe('playerBusted');
    });

    it('numbers the cards of a Triple Draw and stops at a bust', () => {
        const steps = planSteps([
            { type: 'tripleDrawStarted', playerId: 3, byPlayerId: 1, cardId: 9 },
            moved(11, 'deck', 'line:3'),
            moved(12, 'deck', 'line:3'),
            { type: 'playerBusted', playerId: 3, cardId: 12 },
            phase(1),
        ]);
        expect(steps.map((step) => step.kind)).toEqual(['event', 'draw', 'draw']);
        expect(steps[0].moment.type).toBe('tripleDrawStarted');
        expect(steps[1].tripleDraw).toEqual({ playerId: 3, index: 1, of: 3 });
        expect(steps[2].tripleDraw).toEqual({ playerId: 3, index: 2, of: 3 });
        expect(steps[2].moment.type).toBe('playerBusted');
    });

    it('ends a round in one beat without flying the sweep, then deals', () => {
        const summary = { round: 1 };
        const steps = planSteps(
            [
                { type: 'playerStayed', playerId: 3 },
                moved(1, 'line:1', 'discard'),
                moved(2, 'line:2', 'discard'),
                { type: 'roundScored', round: 1, scores: {}, totals: {} },
                { type: 'roundStarted', round: 2, dealerId: 1 },
                moved(7, 'deck', 'line:2'),
                moved(8, 'deck', 'line:3'),
                phase(2),
            ],
            { summary },
        );
        expect(steps.map((step) => step.kind)).toEqual(['event', 'roundEnd', 'roundStart', 'deal', 'deal']);
        expect(steps[1].flightEvents).toEqual([]);
        expect(steps[1].summary).toBe(summary);
        expect(steps[3].flightEvents).toEqual([moved(7, 'deck', 'line:2')]);
    });

    it('gives a spent Lifeline its own beat after the draw', () => {
        const steps = planSteps([
            moved(5, 'deck', 'line:1'),
            moved(5, 'line:1', 'discard'),
            moved(6, 'line:1', 'discard'),
            { type: 'lifelineUsed', playerId: 1, cardId: 5, lifelineCardId: 6 },
        ]);
        expect(steps.map((step) => step.kind)).toEqual(['draw', 'event']);
        expect(steps[1].flightEvents).toHaveLength(2);
        expect(steps[1].moment.type).toBe('lifelineUsed');
    });

    it('does not fly a reshuffle', () => {
        const steps = planSteps([moved(1, 'discard', 'deck'), moved(2, 'discard', 'deck'), { type: 'discardReshuffled', count: 2 }]);
        expect(steps).toHaveLength(1);
        expect(steps[0].flightEvents).toEqual([]);
        expect(steps[0].moment.type).toBe('discardReshuffled');
    });

    it('holds a Lucky Seven longest and shortens everything under reduced motion', () => {
        const [lucky] = planSteps([moved(5, 'deck', 'line:1'), { type: 'luckySeven', playerId: 1 }]);
        const [plain] = planSteps([moved(6, 'deck', 'line:1')]);
        expect(holdFor(lucky)).toBeGreaterThan(holdFor(plain) + 2000);
        expect(holdFor(lucky, { reduced: true })).toBeLessThan(holdFor(lucky));
    });
});

describe('the playback reducer', () => {
    const before = [viewPlayer(1, { roundScore: 3 }), viewPlayer(2, { roundScore: 5 })];

    it('hides arriving cards and holds the old record until the beat plays', () => {
        const steps = planSteps([moved(5, 'deck', 'line:2'), moved(6, 'deck', 'line:2')]);
        let state = enqueueSteps(initialPlayback(), steps, before);
        expect([...hiddenCardIds(state)]).toEqual([5, 6]);
        expect(shownPlayer(state, viewPlayer(2, { roundScore: 20 })).roundScore).toBe(5);

        state = startNextStep(state);
        expect(hiddenCardIds(state).has(5)).toBe(true);
        state = landStep(state);
        expect([...hiddenCardIds(state)]).toEqual([6]);
        state = finishStep(state);
        // Still held: player 2's last change is the second beat.
        expect(shownPlayer(state, viewPlayer(2, { roundScore: 20 })).roundScore).toBe(5);

        state = finishStep(landStep(startNextStep(state)));
        expect(shownPlayer(state, viewPlayer(2, { roundScore: 20 })).roundScore).toBe(20);
        expect(hiddenCardIds(state).size).toBe(0);
    });

    it('pauses on a round summary until it is dismissed', () => {
        const summary = { round: 1 };
        const steps = planSteps(
            [{ type: 'roundScored', round: 1, scores: {}, totals: {} }, { type: 'roundStarted', round: 2, dealerId: 1 }, moved(7, 'deck', 'line:1')],
            { summary },
        );
        let state = enqueueSteps(initialPlayback(), steps, before);
        state = finishStep(startNextStep(state));
        expect(state.summary).toBe(summary);
        expect(startNextStep(state).current).toBeNull();

        state = startNextStep(dismissSummary(state));
        expect(state.current.kind).toBe('roundStart');
    });

    it('shows a bust on its beat, before the player is released', () => {
        const steps = planSteps([moved(5, 'deck', 'line:2'), { type: 'playerBusted', playerId: 2, cardId: 5 }, moved(6, 'deck', 'line:1')]);
        let state = enqueueSteps(initialPlayback(), steps, before);
        expect(shownPlayer(state, viewPlayer(2, { status: 'busted' })).status).toBe('active');

        state = startNextStep(state);
        expect(shownPlayer(state, viewPlayer(2, { status: 'busted' }))).toMatchObject({ status: 'busted', roundScore: 0 });
    });

    it('keeps drawing the finished round until its round-end beat has played', () => {
        const finishedRound = { round: 4, dealerId: 2, lines: { 1: [{ id: 5, key: 'NUMBER_7' }] } };
        const steps = planSteps(
            [moved(5, 'deck', 'line:1'), { type: 'roundScored', round: 4, scores: {}, totals: {} }, { type: 'roundStarted', round: 5, dealerId: 3 }],
            { summary: { round: 4 }, finishedRound },
        );
        let state = enqueueSteps(initialPlayback(), steps, before);
        expect(finishingRound(state)).toBe(finishedRound);

        state = finishStep(landStep(startNextStep(state)));
        expect(finishingRound(state)).toBe(finishedRound);
        state = finishStep(startNextStep(state));
        expect(finishingRound(state)).toBeNull();
    });

    it('skips to the end but keeps the last summary', () => {
        const summary = { round: 3 };
        const steps = planSteps([moved(5, 'deck', 'line:2'), { type: 'roundScored', round: 3, scores: {}, totals: {} }], { summary });
        const state = skipToEnd(enqueueSteps(initialPlayback(), steps, before));
        expect(state.queue).toEqual([]);
        expect(state.held.size).toBe(0);
        expect(state.summary).toBe(summary);
    });
});
