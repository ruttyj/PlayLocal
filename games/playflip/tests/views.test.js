import { assert } from 'chai';
import { CoreEvent } from '@play/core';
import { PlayFlipEvent, PlayerStatus, Phase, ChoiceKind, DECK_LIST } from '../src/index.js';
import {
    playFlip,
    startMatch,
    expectOk,
    rigRoundWithoutDeal,
    eventsOfType,
    hit,
    stay,
} from './helpers.js';

// Every card id shown anywhere in a view, found by walking it.
const shownCardIds = (value, found = []) => {
    if (Array.isArray(value)) {
        value.forEach(item => shownCardIds(item, found));
        return found;
    }
    if (typeof value !== 'object' || value === null) {
        return found;
    }
    if ('id' in value && 'key' in value) {
        found.push(value.id);
        return found;
    }
    for (const [field, child] of Object.entries(value)) {
        if (field !== 'definitions') {
            shownCardIds(child, found);
        }
    }
    return found;
};

const lineKeysInView = (view, playerId) => {
    return view.zones[`line:${playerId}`].cards.map(card => card.key);
};

describe('PlayFlip views', () => {
    describe('the table', () => {
        it('shows every face-up card and only the count of the deck', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['NUMBER_8'],
                lines: { 1: ['NUMBER_8', 'LIFELINE'], 2: ['PLUS_6'], 3: ['NUMBER_11'] },
            });
            expectOk(hit(runtime, 1));
            const state = runtime.getStateForTests();

            const view = runtime.view(3);

            assert.deepEqual(view.zones.deck, { count: state.zones.count('deck') });
            const faceUp = [];
            for (const zoneId of ['discard', 'line:1', 'line:2', 'line:3']) {
                faceUp.push(...state.zones.cardsIn(zoneId));
            }
            assert.sameMembers(shownCardIds(view), faceUp);
            assert.deepEqual(view.zones.discard.cards.map(card => card.key), ['NUMBER_8', 'LIFELINE']);
            assert.deepEqual(lineKeysInView(view, 1), ['NUMBER_8']);
            assert.deepEqual(lineKeysInView(view, 2), ['PLUS_6']);
        });

        it('counts what the deck still holds by key: the whole deck minus every card in sight', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                lines: { 1: ['NUMBER_8', 'NUMBER_12'], 2: ['NUMBER_8', 'LIFELINE'], 3: ['NUMBER_0'] },
            });

            const remaining = runtime.view(2).deckRemaining;

            assert.equal(remaining.NUMBER_8, DECK_LIST.NUMBER_8 - 2);
            assert.equal(remaining.NUMBER_12, DECK_LIST.NUMBER_12 - 1);
            assert.equal(remaining.LIFELINE, DECK_LIST.LIFELINE - 1);
            assert.notProperty(remaining, 'NUMBER_0', 'the only 0 is in a line');
            let total = 0;
            for (const count of Object.values(remaining)) {
                total += count;
            }
            assert.equal(total, runtime.view(2).zones.deck.count);
        });

        it('shows every player the same table', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            const first = runtime.view(1);
            const second = runtime.view(2);

            assert.deepEqual(first.zones, second.zones);
            assert.deepEqual(first.players, second.players);
        });

        it('shows each player\'s status, round score, total and Lifeline', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['NUMBER_3', 'NUMBER_4'],
                lines: { 1: ['NUMBER_3', 'NUMBER_9'], 2: ['NUMBER_5', 'TIMES_2', 'PLUS_2'], 3: ['LIFELINE'] },
                totals: { 1: 12, 2: 40, 3: 0 },
            });
            expectOk(hit(runtime, 1));
            expectOk(stay(runtime, 2));

            assert.deepEqual(runtime.view(3).players, [
                { playerId: 1, status: PlayerStatus.BUSTED, total: 12, roundScore: 0, numberCount: 3, hasLifeline: false },
                { playerId: 2, status: PlayerStatus.STAYED, total: 40, roundScore: 12, numberCount: 1, hasLifeline: false },
                { playerId: 3, status: PlayerStatus.ACTIVE, total: 0, roundScore: 0, numberCount: 0, hasLifeline: true },
            ]);
            assert.deepEqual(runtime.view(3).round, { number: 1, dealerId: 3, turnPlayerId: 3, luckySevenBy: null });
            assert.equal(runtime.view(3).phase, Phase.TURN);
        });

        it('sends the card definitions so clients can draw them', () => {
            const definitions = startMatch().view(1).definitions;

            assert.deepEqual(definitions.LOCK_IN, { kind: 'action', name: 'Lock In', action: 'lockIn' });
            assert.lengthOf(Object.keys(definitions), 22);
        });

        it('returns fresh data that shares nothing with the state', () => {
            const runtime = startMatch({ players: [1, 2] });
            const view = runtime.view(1);

            view.players[0].total = 999;
            view.round.dealerId = 99;
            view.options.targetScore = 1;

            const again = runtime.view(1);
            assert.equal(again.players[0].total, 0);
            assert.equal(again.options.targetScore, 200);
            assert.notEqual(again.round.dealerId, 99);
        });
    });

    describe('a choice in progress', () => {
        it('shows the chooser the request and the options, and everyone else who is choosing', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['TRIPLE_DRAW'] });
            expectOk(hit(runtime, 1));
            const cardId = runtime.getStateForTests().zones.cardsIn('line:1')[0];

            const chooserView = runtime.view(1);
            const otherView = runtime.view(2);

            assert.deepEqual(chooserView.choice, {
                kind: ChoiceKind.TRIPLE_DRAW,
                chooserId: 1,
                cardId,
                requestId: chooserView.choice.requestId,
                options: [1, 2, 3],
                allowedResponses: ['chooseTarget'],
            });
            assert.isNumber(chooserView.choice.requestId);
            assert.deepEqual(otherView.choice, { kind: ChoiceKind.TRIPLE_DRAW, chooserId: 1, cardId });
            assert.equal(otherView.phase, Phase.CHOOSING);
        });

        it('is null when nobody is choosing', () => {
            assert.isNull(startMatch({ seed: 'no choice' }).view(1).choice);
        });
    });

    describe('events', () => {
        it('show every player the card a hit takes, since it lands face up', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { deck: ['NUMBER_4'] });
            const cardId = runtime.getStateForTests().zones.topCard('deck');

            const result = expectOk(hit(runtime, 1));

            const redacted = playFlip.redactEvents(result.events, 2);
            assert.deepEqual(eventsOfType(redacted, CoreEvent.CARD_MOVED), [
                { type: CoreEvent.CARD_MOVED, cardId, from: 'deck', to: 'line:1' },
            ]);
        });

        it('never name a card moving between hidden places', () => {
            const events = [{ type: CoreEvent.CARD_MOVED, cardId: 5, from: 'deck', to: 'deck' }];

            assert.deepEqual(playFlip.redactEvents(events, 1), [
                { type: CoreEvent.CARD_MOVED, cardId: null, from: 'deck', to: 'deck' },
            ]);
        });
    });
});

describe('PlayFlip seeded scenario', () => {
    // Seed 'scenario-5', three players, player 3 dealing. Pinned so a change to the deck, the
    // shuffle or the deal shows up here.
    it('plays the first round of seed "scenario-5" the same way every time', () => {
        const runtime = startMatch({ players: [1, 2, 3], seed: 'scenario-5' });
        const opening = runtime.view(1);
        assert.deepEqual([1, 2, 3].map(playerId => lineKeysInView(opening, playerId)), [
            ['NUMBER_10'],
            ['NUMBER_7'],
            ['NUMBER_7'],
        ]);
        assert.equal(opening.round.turnPlayerId, 1);

        const bust = expectOk(hit(runtime, 1));
        assert.deepEqual(eventsOfType(bust.events, PlayFlipEvent.PLAYER_BUSTED).map(event => event.playerId), [1]);

        expectOk(hit(runtime, 2));
        expectOk(hit(runtime, 3));
        const middle = runtime.view(2);
        assert.deepEqual(lineKeysInView(middle, 2), ['NUMBER_7', 'NUMBER_9']);
        assert.deepEqual(lineKeysInView(middle, 3), ['NUMBER_7', 'TIMES_2']);
        assert.equal(middle.round.turnPlayerId, 2, 'the turn skips busted player 1');

        expectOk(stay(runtime, 2));
        const end = expectOk(stay(runtime, 3));

        assert.deepEqual(eventsOfType(end.events, PlayFlipEvent.ROUND_SCORED), [
            {
                type: PlayFlipEvent.ROUND_SCORED,
                round: 1,
                scores: { 1: 0, 2: 16, 3: 14 },
                totals: { 1: 0, 2: 16, 3: 14 },
                statuses: { 1: PlayerStatus.BUSTED, 2: PlayerStatus.STAYED, 3: PlayerStatus.STAYED },
                luckySevenBy: null,
            },
        ]);
        const next = runtime.view(1);
        assert.include(next.round, { number: 2, dealerId: 1, turnPlayerId: 2 });
        assert.deepEqual([1, 2, 3].map(playerId => lineKeysInView(next, playerId)), [
            ['NUMBER_12'],
            ['NUMBER_9'],
            ['NUMBER_10'],
        ]);
    });
});
