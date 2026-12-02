import { assert } from 'chai';
import { PlayFlipEvent, PlayerStatus, Phase } from '../src/index.js';
import {
    startMatch,
    expectOk,
    rigRoundWithoutDeal,
    lineKeys,
    eventsOfType,
    hit,
    stay,
} from './helpers.js';

const FIVE_NUMBERS = ['NUMBER_1', 'NUMBER_2', 'NUMBER_3', 'NUMBER_4', 'NUMBER_5'];

// Player 1 makes a Lucky Seven on their second hit, after player 2 hit safely, player 3 busted
// and player 4 stayed.
const playToLuckySeven = (runtime) => {
    rigRoundWithoutDeal(runtime, {
        deck: ['NUMBER_6', 'NUMBER_8', 'NUMBER_12', 'NUMBER_7'],
        lines: {
            1: [...FIVE_NUMBERS, 'PLUS_4'],
            2: ['NUMBER_10', 'TIMES_2'],
            3: ['NUMBER_12'],
            4: ['NUMBER_9'],
        },
    });
    expectOk(hit(runtime, 1));
    expectOk(hit(runtime, 2));
    expectOk(hit(runtime, 3));
    expectOk(stay(runtime, 4));
    return expectOk(hit(runtime, 1));
};

// Every player stays at once, ending the round.
const everyoneStays = (runtime) => {
    let result = null;
    for (let count = 0; count < runtime.getStateForTests().players.length; count += 1) {
        result = expectOk(stay(runtime, runtime.view(1).round.turnPlayerId));
    }
    return result;
};

describe('PlayFlip rounds', () => {
    describe('Lucky Seven', () => {
        it('ends the round at once when a player holds seven different numbers', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4] });

            const result = playToLuckySeven(runtime);

            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.LUCKY_SEVEN), [
                { type: PlayFlipEvent.LUCKY_SEVEN, playerId: 1 },
            ]);
            assert.lengthOf(eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED), 1);
            assert.equal(runtime.view(1).round.number, 2);
        });

        it('scores the bonus, while everyone not busted banks what they have', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4] });

            const result = playToLuckySeven(runtime);

            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.deepEqual(scored.scores, {
                1: (1 + 2 + 3 + 4 + 5 + 6 + 7) + 4 + 15,
                2: (10 + 8) * 2,
                3: 0,
                4: 9,
            });
            assert.deepEqual(runtime.view(1).lastRound, {
                number: 1,
                scores: scored.scores,
                statuses: scored.statuses,
                luckySevenBy: 1,
            });
        });

        it('records how everyone finished and who made the Lucky Seven, past the next deal', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4] });

            const result = playToLuckySeven(runtime);

            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.deepEqual(scored.statuses, {
                1: PlayerStatus.ACTIVE,
                2: PlayerStatus.ACTIVE,
                3: PlayerStatus.BUSTED,
                4: PlayerStatus.STAYED,
            });
            assert.equal(scored.luckySevenBy, 1);
            assert.isNull(runtime.view(1).round.luckySevenBy, 'the next round has started');
            assert.equal(runtime.view(1).lastRound.luckySevenBy, 1);
            assert.equal(runtime.view(1).lastRound.statuses[3], PlayerStatus.BUSTED);
        });

        it('uses the luckySevenBonus option', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4], options: { luckySevenBonus: 50 } });

            const result = playToLuckySeven(runtime);

            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.equal(scored.scores[1], 28 + 4 + 50);
        });
    });

    describe('between rounds', () => {
        it('discards every card on the table', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4] });

            playToLuckySeven(runtime);

            // Round 1's lines: player 1 had 8 cards, player 2 had 3, player 3 had 2, player 4 had 1.
            assert.equal(runtime.view(1).zones.discard.count, 14);
        });

        it('moves the dealer one seat left each round, the first turn going left of them', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { dealerId: 3, lines: { 1: ['NUMBER_1'], 2: ['NUMBER_2'], 3: ['NUMBER_3'] } });

            everyoneStays(runtime);
            const second = runtime.view(1).round;
            everyoneStays(runtime);
            const third = runtime.view(1).round;

            assert.include(second, { number: 2, dealerId: 1 });
            assert.include(third, { number: 3, dealerId: 2 });
        });

        it('deals the new round starting left of the new dealer', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { dealerId: 3, lines: { 1: ['NUMBER_1'], 2: ['NUMBER_2'], 3: ['NUMBER_3'] } });

            const result = everyoneStays(runtime);

            const dealtTo = eventsOfType(result.events, 'cardMoved')
                .filter(event => event.from === 'deck')
                .map(event => event.to);
            assert.deepEqual(dealtTo.slice(0, 3), ['line:2', 'line:3', 'line:1']);
            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.ROUND_STARTED), [
                { type: PlayFlipEvent.ROUND_STARTED, round: 2, dealerId: 1 },
            ]);
        });

        it('adds each round\'s scores to the match totals', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { lines: { 1: ['NUMBER_10'], 2: ['NUMBER_5'] }, totals: { 1: 30, 2: 7 } });

            const result = everyoneStays(runtime);

            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.deepEqual(scored.totals, { 1: 40, 2: 12 });
            assert.deepEqual(runtime.view(2).players.map(player => player.total), [40, 12]);
        });

        it('puts everyone back in for the new round', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4] });

            playToLuckySeven(runtime);

            const statuses = runtime.view(1).players.map(player => player.status);
            assert.notInclude(statuses, PlayerStatus.BUSTED);
            assert.notInclude(statuses, PlayerStatus.STAYED);
            assert.isNull(runtime.view(1).round.luckySevenBy);
        });
    });

    describe('the deck running out', () => {
        it('shuffles the discard pile back in when the deck is empty', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, {});
            const state = runtime.getStateForTests();
            for (const cardId of state.zones.cardsIn('deck')) {
                state.zones.move(cardId, 'discard', { emit() {} });
            }

            const result = expectOk(hit(runtime, 1));

            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.DISCARD_RESHUFFLED), [
                { type: PlayFlipEvent.DISCARD_RESHUFFLED, count: 94 },
            ]);
            assert.equal(runtime.view(1).zones.deck.count, 93);
            assert.equal(runtime.view(1).zones.discard.count, 0);
            assert.lengthOf(lineKeys(runtime, 1), 1);
        });

        it('ends the round when there is no card left anywhere', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { lines: { 1: ['NUMBER_7'] } });
            const state = runtime.getStateForTests();
            // Every other card goes in front of player 2, who has busted so scores nothing.
            for (const cardId of state.zones.cardsIn('deck')) {
                state.zones.move(cardId, 'line:2', { emit() {} });
            }
            state.round.statuses[2] = PlayerStatus.BUSTED;

            const result = expectOk(hit(runtime, 1));

            assert.lengthOf(eventsOfType(result.events, PlayFlipEvent.DECK_EXHAUSTED), 1);
            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.deepEqual(scored.scores, { 1: 7, 2: 0 });
            assert.equal(runtime.view(1).round.number, 2);
            assert.equal(runtime.view(1).phase, Phase.TURN);
        });
    });
});
