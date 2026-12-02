import { assert } from 'chai';
import PlayDealGame from '../../src/PlayDealGame.js';
import { Command } from '../../src/protocol/commands.js';
import { Event } from '../../src/protocol/events.js';
import { zoneLayout } from '../../src/state/zones.js';
import { buildTestGame } from '../helpers/buildTestGame.js';
import { expectOk, eventsOfType } from '../helpers/expectResult.js';
import { cardsIn } from '../helpers/readState.js';

// The deck and other hands are hidden by PlayDeal's zone layout; events are redacted from it.
const isHiddenFrom = (zoneId, viewerId) => zoneLayout.isHiddenFrom(zoneId, viewerId);
const redactEvents = zoneLayout.redactEvents;

const cardMovedEvents = (events) => {
    return events.filter(event => event.type === Event.CARD_MOVED);
};

describe('redactEvents', () => {
    it('the deck and other players\' hands are hidden; everything else is visible', () => {
        assert.isTrue(isHiddenFrom('deck', 1));
        assert.isTrue(isHiddenFrom('hand:2', 1));
        assert.isFalse(isHiddenFrom('hand:1', 1));
        for (const zoneId of ['active', 'discard', 'bank:2', 'collection:3', 'pending:1']) {
            assert.isFalse(isHiddenFrom(zoneId, 1), zoneId);
        }
    });

    it('shows a draw to the player drawing, and hides the card ids from everyone else', () => {
        const game = buildTestGame({ deck: { CASH_1: 2, CASH_5: 1 }, hands: { 1: ['NOPE'] } });
        const drawnIds = cardsIn(game, 'deck').slice(-2).reverse();

        const result = expectOk(game.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }));

        const seenByDrawer = cardMovedEvents(redactEvents(result.events, 1));
        const seenByOther = cardMovedEvents(redactEvents(result.events, 2));
        assert.deepEqual(seenByDrawer.map(event => event.cardId), drawnIds);
        assert.deepEqual(seenByOther, [
            { type: Event.CARD_MOVED, cardId: null, from: 'deck', to: 'hand:1' },
            { type: Event.CARD_MOVED, cardId: null, from: 'deck', to: 'hand:1' },
        ]);
    });

    it('reveals a card that leaves a hidden hand for the table', () => {
        const game = buildTestGame({ hands: { 1: ['CASH_3'] }, drawn: true });
        const cash = game.findCardForTests('hand:1', 'CASH_3');

        const result = expectOk(game.dispatch({ type: Command.BANK_CARD, playerId: 1, cardId: cash }));

        assert.deepEqual(cardMovedEvents(redactEvents(result.events, 2)), [
            { type: Event.CARD_MOVED, cardId: cash, from: 'hand:1', to: 'bank:1' },
        ]);
    });

    it('hides the opening deal from everyone but each card\'s new owner', () => {
        const game = new PlayDealGame({ seed: 'deal' });
        expectOk(game.dispatch({ type: Command.JOIN_GAME }));
        expectOk(game.dispatch({ type: Command.JOIN_GAME }));

        const result = expectOk(game.dispatch({ type: Command.START_GAME }));

        assert.lengthOf(cardMovedEvents(result.events), 10);
        for (const viewerId of [1, 2]) {
            for (const event of cardMovedEvents(redactEvents(result.events, viewerId))) {
                const isOwnCard = event.to === `hand:${viewerId}`;
                assert.equal(event.cardId !== null, isOwnCard, `player ${viewerId}, card to ${event.to}`);
            }
        }
    });

    // A card id gives its card away, and even the bare event would say a two-set wild is there.
    it('keeps a wild flipped in a hand from everyone but its owner', () => {
        const game = buildTestGame({ hands: { 1: ['WILD_PROPERTY_GREEN_BLUE'] }, drawn: true });
        const wild = game.findCardForTests('hand:1', 'WILD_PROPERTY_GREEN_BLUE');

        const result = expectOk(game.dispatch({ type: Command.FLIP_WILD, playerId: 1, cardId: wild }));

        const flipped = { type: Event.WILD_FLIPPED, cardId: wild, activeSet: 'green', zoneId: 'hand:1' };
        assert.deepEqual(redactEvents(result.events, 1), [flipped]);
        assert.deepEqual(redactEvents(result.events, 2), []);
        assert.notInclude(JSON.stringify(redactEvents(result.events, 3)), String(wild));
    });

    it('shows every player a wild flipped in a collection', () => {
        const game = buildTestGame({ collections: { 1: [['WILD_PROPERTY_GREEN_BLUE']] }, drawn: true });
        const wild = game.findCardForTests('collection:1', 'WILD_PROPERTY_GREEN_BLUE');

        const result = expectOk(game.dispatch({ type: Command.FLIP_WILD, playerId: 1, cardId: wild }));

        assert.deepEqual(redactEvents(result.events, 2), [
            { type: Event.WILD_FLIPPED, cardId: wild, activeSet: 'green', zoneId: 'collection:1' },
        ]);
    });

    it('leaves other events and the original list alone', () => {
        const game = buildTestGame({ deck: { CASH_1: 2 } });

        const result = expectOk(game.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }));
        const before = JSON.parse(JSON.stringify(result.events));
        const redacted = redactEvents(result.events, 2);

        assert.deepEqual(result.events, before, 'the original events are unchanged');
        assert.deepEqual(eventsOfType({ events: redacted }, Event.PHASE_CHANGED), eventsOfType(result, Event.PHASE_CHANGED));
        assert.lengthOf(redacted, result.events.length);
    });
});
