import { describe, expect, it } from 'vitest';
import { finishingRound, holdFor, planSteps } from '../../src/games/playflip/playback.js';
import { moved } from './fixtures.js';

const phase = (playerId) => ({ type: 'phaseChanged', playerId, phase: 'turn' });

describe('planSteps', () => {
    it('makes one beat per draw, with the bust in the beat that caused it', () => {
        const steps = planSteps([moved(5, 'deck', 'line:2'), { type: 'playerBusted', playerId: 2, cardId: 5 }, phase(3)]);
        expect(steps).toHaveLength(1);
        expect(steps[0]).toMatchObject({ kind: 'draw', arrivingCardIds: [5], holds: [2] });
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

    it("holds someone else's draw only for its flight, but not a Triple Draw's cards", () => {
        const [draw] = planSteps([moved(6, 'deck', 'line:2')]);
        expect(draw.drawerId).toBe(2);
        expect(holdFor(draw, { viewerId: 1 })).toBeLessThan(holdFor(draw, { viewerId: 2 }));

        const steps = planSteps([{ type: 'tripleDrawStarted', playerId: 2, byPlayerId: 2, cardId: 9 }, moved(6, 'deck', 'line:2')]);
        expect(holdFor(steps[1], { viewerId: 1 })).toBe(holdFor(steps[1], { viewerId: 2 }));
    });
});

describe('what the queue is told', () => {
    it('holds the players a beat changes and shows a bust on its beat', () => {
        const steps = planSteps([moved(5, 'deck', 'line:2'), { type: 'playerBusted', playerId: 2, cardId: 5 }, moved(6, 'deck', 'line:1')]);
        expect(steps[0]).toMatchObject({ holds: [2], arrivingCardIds: [5], patch: { 2: { status: 'busted', roundScore: 0 } } });
        expect(steps[1]).toMatchObject({ holds: [1], patch: null });
    });

    it('pauses on a round summary, but not after the last round', () => {
        const summary = { round: 1, isMatchOver: false };
        const [roundEnd] = planSteps([{ type: 'roundScored', round: 1, scores: {}, totals: {} }], { summary });
        expect(roundEnd.pause).toBe(summary);

        const finalSummary = { round: 6, isMatchOver: true };
        const [finalEnd] = planSteps(
            [{ type: 'roundScored', round: 6, scores: {}, totals: {} }, { type: 'matchOver', winners: [1], totals: {} }],
            { summary: finalSummary },
        );
        expect(finalEnd.pause).toBeUndefined();
        expect(holdFor(finalEnd)).toBeGreaterThan(holdFor(roundEnd));
    });

    it('keeps drawing the finished round until its round-end beat has played', () => {
        const finishedRound = { round: 4, dealerId: 2, lines: { 1: [{ id: 5, key: 'NUMBER_7' }] } };
        const steps = planSteps(
            [moved(5, 'deck', 'line:1'), { type: 'roundScored', round: 4, scores: {}, totals: {} }, { type: 'roundStarted', round: 5, dealerId: 3 }],
            { summary: { round: 4 }, finishedRound },
        );
        expect(finishingRound(steps)).toBe(finishedRound);
        expect(finishingRound(steps.slice(1))).toBe(finishedRound);
        expect(finishingRound(steps.slice(2))).toBeNull();
    });
});
