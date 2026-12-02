import { describe, expect, it } from 'vitest';
import {
    bustRisk,
    collectCardKeys,
    controlsFrom,
    lineStatus,
    opponentOrder,
    orderLine,
    repeatedNumberIds,
    roundSummaryFrom,
    waitingOn,
} from '../../src/games/playflip/model.js';
import { faceForKey } from '../../src/games/playflip/faces.jsx';
import { DEFINITIONS, chooseMoves, hitStayMoves, makeView, moved, viewPlayer } from './fixtures.js';

describe('orderLine', () => {
    it('puts numbers low to high, then modifiers, the Lifeline and other actions', () => {
        const cards = [
            { id: 1, key: 'LOCK_IN' },
            { id: 2, key: 'NUMBER_9' },
            { id: 3, key: 'LIFELINE' },
            { id: 4, key: 'TIMES_2' },
            { id: 5, key: 'NUMBER_2' },
            { id: 6, key: 'PLUS_4' },
        ];
        expect(orderLine(cards, DEFINITIONS).map((card) => card.key)).toEqual(['NUMBER_2', 'NUMBER_9', 'PLUS_4', 'TIMES_2', 'LIFELINE', 'LOCK_IN']);
    });
});

describe('repeatedNumberIds', () => {
    it('marks both cards of a repeated number and nothing else', () => {
        const cards = [
            { id: 1, key: 'NUMBER_9' },
            { id: 2, key: 'NUMBER_3' },
            { id: 3, key: 'NUMBER_9' },
            { id: 4, key: 'PLUS_4' },
        ];
        expect([...repeatedNumberIds(cards, DEFINITIONS)]).toEqual([1, 3]);
    });
});

describe('bustRisk', () => {
    it('counts the copies of my numbers nobody can see', () => {
        // I hold a 3 and a 5: 3 + 5 copies, minus mine, the 5 in Jo's line and the 3 in the
        // discard pile leaves 1 + 3 in the deck.
        const view = makeView({
            lines: { 1: [[10, 'NUMBER_3'], [11, 'NUMBER_5'], [12, 'PLUS_4']], 2: [[20, 'NUMBER_5']] },
            discard: [[30, 'NUMBER_3']],
            deckCount: 40,
        });
        expect(bustRisk(view, 1)).toEqual({ bustCards: 4, poolCount: 40, chance: 0.1, hasLifeline: false });
    });

    it('uses the discard pile as the pool when the deck is empty', () => {
        const view = makeView({ lines: { 1: [[10, 'NUMBER_3']] }, discard: [[30, 'NUMBER_3'], [31, 'NUMBER_7']], deckCount: 0 });
        expect(bustRisk(view, 1)).toMatchObject({ bustCards: 1, poolCount: 2, chance: 0.5 });
    });

    it('is null for a player who is out of the round', () => {
        const view = makeView({ players: [viewPlayer(1, { status: 'stayed' }), viewPlayer(2), viewPlayer(3)] });
        expect(bustRisk(view, 1)).toBeNull();
    });
});

describe('seats and status', () => {
    it('orders opponents from the player after me', () => {
        expect(opponentOrder([viewPlayer(1), viewPlayer(2), viewPlayer(3)], 2)).toEqual([3, 1]);
    });

    it('words each status for its chip', () => {
        const view = makeView({ round: { turnPlayerId: 2, luckySevenBy: 3 } });
        expect(lineStatus(viewPlayer(1, { status: 'busted' }), view, true).label).toBe('Bust');
        expect(lineStatus(viewPlayer(1, { status: 'lockedIn' }), view, true).label).toBe('Locked in');
        expect(lineStatus(viewPlayer(2), view, false).label).toBe('Their turn');
        expect(lineStatus(viewPlayer(3), view, false).label).toBe('Lucky 7');
        expect(lineStatus(viewPlayer(1), view, true).label).toBe('In');
    });

    it('waits on the chooser while a choice is open', () => {
        expect(waitingOn(makeView({ choice: { kind: 'lockIn', chooserId: 3, cardId: 9 } }))).toBe(3);
        expect(waitingOn(makeView({ winners: [1] }))).toBeNull();
    });
});

describe('controlsFrom', () => {
    it('finds Hit and Stay', () => {
        const controls = controlsFrom(hitStayMoves(1));
        expect(controls.hit.command).toEqual({ type: 'hit', playerId: 1 });
        expect(controls.stay.command).toEqual({ type: 'stay', playerId: 1 });
        expect(controls.choice).toBeNull();
    });

    it('groups chooseTarget moves by the player they pick', () => {
        const controls = controlsFrom(chooseMoves(1, 44, [1, 3]));
        expect(controls.hit).toBeNull();
        expect(controls.choice.cardId).toBe(44);
        expect(controls.choice.targets.map((target) => target.playerId)).toEqual([1, 3]);
        expect(controls.choice.targets[1].move.command.targetPlayerId).toBe(3);
    });

    it('offers nothing without legal moves', () => {
        expect(controlsFrom([])).toEqual({ hit: null, stay: null, choice: null });
    });
});

describe('roundSummaryFrom', () => {
    it('rebuilds each final line and status from the batch', () => {
        const previous = makeView({ players: [viewPlayer(1, { status: 'stayed' }), viewPlayer(2), viewPlayer(3)] });
        const events = [
            moved(40, 'deck', 'line:2'),
            { type: 'playerBusted', playerId: 2, cardId: 40 },
            moved(10, 'line:1', 'discard'),
            moved(20, 'line:2', 'discard'),
            moved(40, 'line:2', 'discard'),
            moved(30, 'line:3', 'discard'),
            { type: 'roundScored', round: 4, scores: { 1: 12, 2: 0, 3: 9 }, totals: { 1: 112, 2: 80, 3: 130 } },
            { type: 'roundStarted', round: 5, dealerId: 1 },
        ];
        const cardKeys = new Map([[10, 'NUMBER_12'], [20, 'NUMBER_9'], [40, 'NUMBER_9'], [30, 'NUMBER_9']]);
        const summary = roundSummaryFrom(events, previous, cardKeys, 200);

        expect(summary).toMatchObject({ round: 4, targetScore: 200, isMatchOver: false });
        expect(summary.rows.map((row) => row.playerId)).toEqual([3, 1, 2]);
        expect(summary.rows[2]).toMatchObject({ playerId: 2, score: 0, total: 80, previousTotal: 80, status: 'busted' });
        expect(summary.rows[2].cards.map((card) => card.id)).toEqual([20, 40]);
        expect(summary.rows[1].status).toBe('stayed');
        expect(summary.rows[0].status).toBe('active');
    });

    it('notes a Lucky Seven and the end of the match', () => {
        const events = [
            { type: 'luckySeven', playerId: 3 },
            { type: 'roundScored', round: 2, scores: { 1: 0, 2: 0, 3: 70 }, totals: { 1: 10, 2: 0, 3: 210 } },
            { type: 'matchOver', winners: [3], totals: { 1: 10, 2: 0, 3: 210 } },
        ];
        const summary = roundSummaryFrom(events, null, new Map(), 200);
        expect(summary).toMatchObject({ isMatchOver: true, winners: [3] });
        expect(summary.rows[0].status).toBe('luckySeven');
    });

    it('is null for a batch without a score', () => {
        expect(roundSummaryFrom([moved(1, 'deck', 'line:1')], null, new Map(), 200)).toBeNull();
    });
});

describe('collectCardKeys and faces', () => {
    it('collects every visible card id', () => {
        const view = makeView({ lines: { 2: [[20, 'NUMBER_9']] }, discard: [[30, 'LIFELINE']] });
        expect([...collectCardKeys(view).entries()]).toEqual([[30, 'LIFELINE'], [20, 'NUMBER_9']]);
    });

    it('names cards with our words', () => {
        expect(faceForKey('NUMBER_7', DEFINITIONS)).toMatchObject({ big: '7', ariaLabel: '7' });
        expect(faceForKey('TIMES_2', DEFINITIONS)).toMatchObject({ big: '×2', label: 'Double' });
        expect(faceForKey('PLUS_4', DEFINITIONS)).toMatchObject({ big: '+4' });
        expect(faceForKey('LOCK_IN', DEFINITIONS).label).toBe('Lock In');
        expect(faceForKey('TRIPLE_DRAW', DEFINITIONS).label).toBe('Triple Draw');
        expect(faceForKey('LIFELINE', DEFINITIONS).label).toBe('Lifeline');
        expect(faceForKey('MYSTERY', DEFINITIONS)).toBeNull();
    });
});
