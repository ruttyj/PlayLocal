import { assert } from 'chai';
import { CoreErrors, CoreEvent } from '@play/core';
import { PlayFlipEvent, PlayerStatus, Phase } from '../src/index.js';
import {
    startMatch,
    expectOk,
    expectRefused,
    rigRound,
    rigRoundWithoutDeal,
    lineKeys,
    discardKeys,
    statusOf,
    eventsOfType,
    hit,
    stay,
} from './helpers.js';

const turnPlayerOf = (runtime) => {
    return runtime.view(1).round.turnPlayerId;
};

describe('PlayFlip turns', () => {
    describe('the deal', () => {
        it('deals one face-up card to each player, starting left of the dealer', () => {
            const runtime = startMatch({ players: [1, 2, 3] });

            const events = rigRound(runtime, { dealerId: 1, deck: ['NUMBER_3', 'NUMBER_5', 'NUMBER_7'] });

            assert.deepEqual(lineKeys(runtime, 2), ['NUMBER_3']);
            assert.deepEqual(lineKeys(runtime, 3), ['NUMBER_5']);
            assert.deepEqual(lineKeys(runtime, 1), ['NUMBER_7']);
            assert.deepEqual(eventsOfType(events, PlayFlipEvent.ROUND_STARTED), [
                { type: PlayFlipEvent.ROUND_STARTED, round: 1, dealerId: 1 },
            ]);
            assert.equal(runtime.view(1).zones.deck.count, 94 - 3);
        });

        it('gives the first turn to the player left of the dealer', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRound(runtime, { dealerId: 1, deck: ['NUMBER_3', 'NUMBER_5', 'NUMBER_7'] });

            assert.equal(turnPlayerOf(runtime), 2);
            assert.equal(runtime.view(1).phase, Phase.TURN);
            assert.deepEqual(runtime.legalActions(2), ['hit', 'stay']);
            assert.deepEqual(runtime.legalActions(1), []);
        });

        it('makes the last player listed the first dealer, so the first player starts', () => {
            const runtime = startMatch({ players: [4, 7, 9] });
            const view = runtime.view(4);

            assert.equal(view.round.number, 1);
            assert.equal(view.round.dealerId, 9);
            assert.notEqual(view.zones['line:4'].count, 0, 'the first player was dealt a card');
        });
    });

    describe('hitting', () => {
        it('takes the top card face up and passes the turn left', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['NUMBER_9'] });
            const deckTop = runtime.getStateForTests().zones.topCard('deck');

            const result = expectOk(hit(runtime, 1));

            assert.deepEqual(lineKeys(runtime, 1), ['NUMBER_9']);
            assert.deepEqual(eventsOfType(result.events, CoreEvent.CARD_MOVED), [
                { type: CoreEvent.CARD_MOVED, cardId: deckTop, from: 'deck', to: 'line:1' },
            ]);
            assert.deepEqual(eventsOfType(result.events, CoreEvent.PHASE_CHANGED), [
                { type: CoreEvent.PHASE_CHANGED, playerId: 2, phase: Phase.TURN },
            ]);
            assert.equal(turnPlayerOf(runtime), 2);
        });

        it('lets the turn come back round to the same player', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { deck: ['NUMBER_9', 'NUMBER_8', 'NUMBER_7'] });

            expectOk(hit(runtime, 1));
            expectOk(hit(runtime, 2));
            expectOk(hit(runtime, 1));

            assert.deepEqual(lineKeys(runtime, 1), ['NUMBER_9', 'NUMBER_7']);
            assert.deepEqual(lineKeys(runtime, 2), ['NUMBER_8']);
        });

        it('keeps modifiers in front of the player', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { deck: ['PLUS_8', 'TIMES_2'], lines: { 1: ['NUMBER_6'] } });

            expectOk(hit(runtime, 1));
            expectOk(hit(runtime, 2));

            assert.deepEqual(lineKeys(runtime, 1), ['NUMBER_6', 'PLUS_8']);
            assert.equal(runtime.view(1).players[0].roundScore, 14);
            assert.deepEqual(lineKeys(runtime, 2), ['TIMES_2']);
        });

        it('refuses a player whose turn it isn\'t', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['NUMBER_9'] });

            expectRefused(hit(runtime, 2), CoreErrors.NOT_YOUR_TURN);
            expectRefused(stay(runtime, 3), CoreErrors.NOT_YOUR_TURN);
        });
    });

    describe('staying', () => {
        it('banks the player, who is out for the round and skipped from then on', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['NUMBER_9', 'NUMBER_8'],
                lines: { 1: ['NUMBER_4'] },
            });

            const result = expectOk(stay(runtime, 1));
            expectOk(hit(runtime, 2));
            expectOk(hit(runtime, 3));

            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.PLAYER_STAYED), [
                { type: PlayFlipEvent.PLAYER_STAYED, playerId: 1 },
            ]);
            assert.equal(statusOf(runtime, 1), PlayerStatus.STAYED);
            assert.equal(turnPlayerOf(runtime), 2, 'the turn skips player 1');
            assert.deepEqual(runtime.legalActions(1), []);
            assert.equal(runtime.view(2).players[0].roundScore, 4);
        });

        it('ends the round when the last active player stays', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { lines: { 1: ['NUMBER_4'], 2: ['NUMBER_6'] } });

            expectOk(stay(runtime, 1));
            const result = expectOk(stay(runtime, 2));

            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED), [
                {
                    type: PlayFlipEvent.ROUND_SCORED,
                    round: 1,
                    scores: { 1: 4, 2: 6 },
                    totals: { 1: 4, 2: 6 },
                    statuses: { 1: PlayerStatus.STAYED, 2: PlayerStatus.STAYED },
                    luckySevenBy: null,
                },
            ]);
        });
    });

    describe('busting', () => {
        it('busts a player who takes a number they already have', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['NUMBER_5'],
                lines: { 1: ['NUMBER_5', 'PLUS_10'] },
            });
            const duplicateId = runtime.getStateForTests().zones.topCard('deck');

            const result = expectOk(hit(runtime, 1));

            assert.equal(statusOf(runtime, 1), PlayerStatus.BUSTED);
            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.PLAYER_BUSTED), [
                { type: PlayFlipEvent.PLAYER_BUSTED, playerId: 1, cardId: duplicateId },
            ]);
            assert.deepEqual(lineKeys(runtime, 1), ['NUMBER_5', 'PLUS_10', 'NUMBER_5'], 'the duplicate stays on show');
            assert.equal(runtime.view(1).players[0].roundScore, 0);
            assert.equal(turnPlayerOf(runtime), 2);
        });

        it('scores a busted player 0 for the round', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, {
                deck: ['NUMBER_5'],
                lines: { 1: ['NUMBER_5', 'NUMBER_12'], 2: ['NUMBER_3'] },
            });

            expectOk(hit(runtime, 1));
            const result = expectOk(stay(runtime, 2));

            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.deepEqual(scored.scores, { 1: 0, 2: 3 });
        });

        it('lets a Lifeline cancel the duplicate: both are discarded and the player stays in', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, {
                deck: ['NUMBER_5'],
                lines: { 1: ['NUMBER_5', 'LIFELINE'] },
            });
            const state = runtime.getStateForTests();
            const duplicateId = state.zones.topCard('deck');
            const lifelineId = state.zones.cardsIn('line:1')[1];

            const result = expectOk(hit(runtime, 1));

            assert.equal(statusOf(runtime, 1), PlayerStatus.ACTIVE);
            assert.deepEqual(lineKeys(runtime, 1), ['NUMBER_5']);
            assert.deepEqual(discardKeys(runtime), ['NUMBER_5', 'LIFELINE']);
            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.LIFELINE_USED), [
                { type: PlayFlipEvent.LIFELINE_USED, playerId: 1, cardId: duplicateId, lifelineCardId: lifelineId },
            ]);
            assert.isFalse(runtime.view(1).players[0].hasLifeline);
        });

        it('ends the round when the last active player busts', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, {
                deck: ['NUMBER_5'],
                lines: { 1: ['NUMBER_7'], 2: ['NUMBER_5'] },
            });
            expectOk(stay(runtime, 1));

            const result = expectOk(hit(runtime, 2));

            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.deepEqual(scored.scores, { 1: 7, 2: 0 });
            assert.equal(runtime.view(1).round.number, 2);
        });
    });
});
