import { assert } from 'chai';
import { Command } from '../../src/protocol/commands.js';
import { Errors } from '../../src/protocol/errors.js';
import { Event } from '../../src/protocol/events.js';
import { Stage } from '../../src/protocol/stages.js';
import { Phase, currentPhase } from '../../src/rules/phases.js';
import { RequestKind, RequestStatus } from '../../src/state/Request.js';
import { buildTestGame } from '../helpers/buildTestGame.js';
import { expectOk, expectError, eventsOfType } from '../helpers/expectResult.js';
import { keysIn, turnOf } from '../helpers/readState.js';
import { requestOpenedFor, sayNo, requestStatus } from '../helpers/requests.js';

// Tests for the abilities that take property from another player: stealProperty (STEAL_PROPERTY),
// swapProperty (SWAP_PROPERTY) and stealCollection (HOSTILE_TAKEOVER).

// fields: the ability's extra command fields.
const playFromHand = (game, key, fields = {}) => {
    const cardId = game.findCardForTests('hand:1', key);
    return game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId, ...fields });
};

const giveIn = (game, playerId, requestId) => {
    return game.dispatch({ type: Command.GIVE_IN, playerId, requestId });
};

const place = (game, requestId, key, collectionId) => {
    const cardId = game.findCardForTests(`pending:${requestId}`, key);
    return game.dispatch({ type: Command.PLACE_PROPERTY, playerId: 1, requestId, cardId, collectionId });
};

const phaseOf = (game) => {
    return currentPhase(game.getStateForTests());
};

const collectionIdsOf = (game, playerId) => {
    return game.getStateForTests().collections.idsOf(playerId);
};

// The first card with this key in any of the player's collections, or null.
const findInCollections = (game, playerId, key) => {
    for (const collectionId of collectionIdsOf(game, playerId)) {
        const cardId = game.findCardForTests(`collection:${collectionId}`, key);
        if (cardId !== null) {
            return cardId;
        }
    }
    return null;
};

describe('stealProperty', () => {
    // Player 2 has a lone blue and an incomplete green pair; player 1 holds the steal card.
    const stealGame = (layout = {}) => {
        return buildTestGame({
            hands: { 1: ['STEAL_PROPERTY'], 2: ['NOPE'] },
            banks: layout.banks,
            collections: {
                1: [['PROPERTY_RED_1']],
                2: [['PROPERTY_BLUE_1'], ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2']],
                ...layout.collections,
            },
            drawn: true,
        });
    };

    const steal = (game, key) => {
        return playFromHand(game, 'STEAL_PROPERTY', {
            targetPlayerId: 2,
            targetCardId: findInCollections(game, 2, key),
        });
    };

    it('opens a contestable request naming the card, which stays put until answered', () => {
        const game = stealGame();
        const targetCardId = game.findCardForTests('collection:3', 'PROPERTY_GREEN_1');

        const result = expectOk(steal(game, 'PROPERTY_GREEN_1'));

        const [opened] = eventsOfType(result, Event.REQUEST_OPENED);
        assert.equal(opened.kind, RequestKind.STEAL_PROPERTY);
        assert.equal(opened.targetId, 2);
        assert.deepEqual(opened.payload, { targetCardId });
        assert.isTrue(opened.contestable);
        assert.deepEqual(keysIn(game, 'active'), ['STEAL_PROPERTY']);
        assert.deepEqual(keysIn(game, 'collection:3'), ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2']);
        assert.equal(turnOf(game).actionsUsed, 1);
        assert.equal(phaseOf(game), Phase.RESPONSES);
    });

    it('giving in sends the card to the pending zone for the thief to place', () => {
        const game = stealGame();
        const requestId = requestOpenedFor(expectOk(steal(game, 'PROPERTY_GREEN_1')), 2);

        expectOk(giveIn(game, 2, requestId));

        assert.deepEqual(keysIn(game, `pending:${requestId}`), ['PROPERTY_GREEN_1']);
        assert.deepEqual(keysIn(game, 'collection:3'), ['PROPERTY_GREEN_2']);
        assert.equal(requestStatus(game, requestId), RequestStatus.AGREED);
        assert.equal(phaseOf(game), Phase.RESPONSES);

        expectOk(place(game, requestId, 'PROPERTY_GREEN_1'));

        assert.equal(requestStatus(game, requestId), RequestStatus.CLOSED);
        assert.equal(phaseOf(game), Phase.ACTION);
        const newCollectionId = collectionIdsOf(game, 1)[1];
        assert.deepEqual(keysIn(game, `collection:${newCollectionId}`), ['PROPERTY_GREEN_1']);
    });

    it('a collection the theft empties is removed', () => {
        const game = stealGame();
        const requestId = requestOpenedFor(expectOk(steal(game, 'PROPERTY_BLUE_1')), 2);

        expectOk(giveIn(game, 2, requestId));

        assert.deepEqual(collectionIdsOf(game, 2), [3]);
    });

    it('a "No" that stands keeps the card where it is', () => {
        const game = stealGame();
        const requestId = requestOpenedFor(expectOk(steal(game, 'PROPERTY_BLUE_1')), 2);

        sayNo(game, 2, requestId);
        expectOk(giveIn(game, 1, requestId));

        assert.equal(requestStatus(game, requestId), RequestStatus.CANCELLED);
        assert.deepEqual(keysIn(game, 'collection:2'), ['PROPERTY_BLUE_1']);
        assert.equal(phaseOf(game), Phase.ACTION);
    });

    it('refuses a card from a complete set', () => {
        const game = stealGame({
            collections: { 2: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2']] },
        });
        const brownId = game.findCardForTests('collection:2', 'PROPERTY_BROWN_1');

        expectError(
            playFromHand(game, 'STEAL_PROPERTY', { targetPlayerId: 2, targetCardId: brownId }),
            Errors.BAD_TARGET,
        );
    });

    it('refuses a card that isn\'t in one of the target\'s collections', () => {
        const game = stealGame({ banks: { 2: ['CASH_1'] } });
        const ownRedId = game.findCardForTests('collection:1', 'PROPERTY_RED_1');
        const bankedId = game.findCardForTests('bank:2', 'CASH_1');
        const handId = game.findCardForTests('hand:2', 'NOPE');

        for (const targetCardId of [ownRedId, bankedId, handId, undefined]) {
            expectError(
                playFromHand(game, 'STEAL_PROPERTY', { targetPlayerId: 2, targetCardId }),
                Errors.BAD_TARGET,
            );
        }
        assert.deepEqual(keysIn(game, 'hand:1'), ['STEAL_PROPERTY']);
    });

    it('refuses a house or hotel sitting on a set', () => {
        const game = stealGame({
            collections: { 2: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2', 'HOUSE']] },
        });
        const houseId = game.findCardForTests('collection:2', 'HOUSE');

        expectError(
            playFromHand(game, 'STEAL_PROPERTY', { targetPlayerId: 2, targetCardId: houseId }),
            Errors.BAD_TARGET,
        );
    });

    it('needs a target player other than yourself', () => {
        const game = stealGame();
        const ownRedId = game.findCardForTests('collection:1', 'PROPERTY_RED_1');

        expectError(
            playFromHand(game, 'STEAL_PROPERTY', { targetPlayerId: 1, targetCardId: ownRedId }),
            Errors.BAD_TARGET,
        );
        expectError(
            playFromHand(game, 'STEAL_PROPERTY', { targetPlayerId: 9, targetCardId: ownRedId }),
            Errors.BAD_TARGET,
        );
    });
});

describe('swapProperty', () => {
    // Player 1 offers a red from an incomplete pair; player 2 has a lone blue.
    const swapGame = (layout = {}) => {
        return buildTestGame({
            hands: { 1: ['SWAP_PROPERTY'] },
            collections: {
                1: [['PROPERTY_RED_1', 'PROPERTY_RED_2'], ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2']],
                2: [['PROPERTY_BLUE_1'], ['PROPERTY_CYAN_1', 'PROPERTY_CYAN_2', 'PROPERTY_CYAN_3']],
                ...layout.collections,
            },
            drawn: true,
        });
    };

    const swapCommandFields = (game, targetKey, offeredKey) => {
        return {
            targetPlayerId: 2,
            targetCardId: findInCollections(game, 2, targetKey),
            offeredCardId: findInCollections(game, 1, offeredKey),
        };
    };

    it('opens a contestable request naming both cards', () => {
        const game = swapGame();
        const fields = swapCommandFields(game, 'PROPERTY_BLUE_1', 'PROPERTY_RED_1');

        const result = expectOk(playFromHand(game, 'SWAP_PROPERTY', fields));

        const [opened] = eventsOfType(result, Event.REQUEST_OPENED);
        assert.equal(opened.kind, RequestKind.SWAP_PROPERTY);
        assert.deepEqual(opened.payload, {
            targetCardId: fields.targetCardId,
            offeredCardId: fields.offeredCardId,
        });
        assert.isTrue(opened.contestable);
        assert.equal(turnOf(game).actionsUsed, 1);
    });

    it('giving in swaps the cards: the target\'s waits for the author, the offered one starts a target collection', () => {
        const game = swapGame();
        const fields = swapCommandFields(game, 'PROPERTY_BLUE_1', 'PROPERTY_RED_1');
        const requestId = requestOpenedFor(expectOk(playFromHand(game, 'SWAP_PROPERTY', fields)), 2);

        expectOk(giveIn(game, 2, requestId));

        assert.deepEqual(keysIn(game, `pending:${requestId}`), ['PROPERTY_BLUE_1']);
        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_RED_2']);
        assert.deepEqual(collectionIdsOf(game, 2), [4, 5], 'the emptied blue collection is removed');
        assert.deepEqual(keysIn(game, 'collection:5'), ['PROPERTY_RED_1']);

        expectOk(place(game, requestId, 'PROPERTY_BLUE_1'));

        assert.equal(requestStatus(game, requestId), RequestStatus.CLOSED);
        assert.equal(phaseOf(game), Phase.ACTION);
    });

    it('refuses to take or give a card from a complete set', () => {
        const game = swapGame();

        expectError(
            playFromHand(game, 'SWAP_PROPERTY', swapCommandFields(game, 'PROPERTY_CYAN_1', 'PROPERTY_RED_1')),
            Errors.BAD_TARGET,
        );
        expectError(
            playFromHand(game, 'SWAP_PROPERTY', swapCommandFields(game, 'PROPERTY_BLUE_1', 'PROPERTY_BROWN_1')),
            Errors.BAD_TARGET,
        );
    });

    it('refuses an offered card that isn\'t in one of your collections', () => {
        const game = swapGame();
        const fields = swapCommandFields(game, 'PROPERTY_BLUE_1', 'PROPERTY_RED_1');
        const targetsCyan = findInCollections(game, 2, 'PROPERTY_CYAN_1');

        expectError(
            playFromHand(game, 'SWAP_PROPERTY', { ...fields, offeredCardId: targetsCyan }),
            Errors.BAD_TARGET,
        );
        expectError(
            playFromHand(game, 'SWAP_PROPERTY', { ...fields, offeredCardId: undefined }),
            Errors.BAD_TARGET,
        );
    });
});

describe('stealCollection', () => {
    // Player 2 has a complete brown set with a house and hotel, and an incomplete blue.
    const hostileTakeoverGame = (layout = {}) => {
        return buildTestGame({
            hands: { 1: ['HOSTILE_TAKEOVER'] },
            collections: {
                1: [['PROPERTY_RED_1']],
                2: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2', 'HOUSE', 'HOTEL'], ['PROPERTY_BLUE_1']],
                ...layout.collections,
            },
            settings: layout.settings,
            drawn: true,
        });
    };

    const breakDeal = (game, targetCollectionId) => {
        return playFromHand(game, 'HOSTILE_TAKEOVER', { targetPlayerId: 2, targetCollectionId });
    };

    it('opens a contestable request naming the collection', () => {
        const game = hostileTakeoverGame();

        const result = expectOk(breakDeal(game, 2));

        const [opened] = eventsOfType(result, Event.REQUEST_OPENED);
        assert.equal(opened.kind, RequestKind.STEAL_COLLECTION);
        assert.deepEqual(opened.payload, { targetCollectionId: 2 });
        assert.isTrue(opened.contestable);
        assert.deepEqual(keysIn(game, 'collection:2'), ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2', 'HOUSE', 'HOTEL']);
    });

    it('giving in hands over the whole set, buildings included, as a new collection', () => {
        const game = hostileTakeoverGame();
        const requestId = requestOpenedFor(expectOk(breakDeal(game, 2)), 2);

        expectOk(giveIn(game, 2, requestId));

        assert.deepEqual(collectionIdsOf(game, 2), [3]);
        assert.deepEqual(collectionIdsOf(game, 1), [1, 4]);
        assert.deepEqual(keysIn(game, 'collection:4'), ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2', 'HOUSE', 'HOTEL']);
        assert.deepEqual(keysIn(game, 'bank:2'), [], 'the buildings never fall to the bank');
        assert.equal(requestStatus(game, requestId), RequestStatus.CLOSED);
        assert.equal(phaseOf(game), Phase.ACTION);
    });

    it('a stolen set can win the game', () => {
        const game = hostileTakeoverGame({
            settings: { setsToWin: 2 },
            collections: { 1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2']] },
        });
        const requestId = requestOpenedFor(expectOk(breakDeal(game, 2)), 2);

        const result = expectOk(giveIn(game, 2, requestId));

        assert.deepEqual(eventsOfType(result, Event.GAME_WON).map(event => event.playerId), [1]);
        assert.equal(game.getStateForTests().status.stage, Stage.FINISHED);
    });

    it('refuses an incomplete set, or a collection that isn\'t the target\'s', () => {
        const game = hostileTakeoverGame();

        expectError(breakDeal(game, 3), Errors.BAD_TARGET);
        expectError(breakDeal(game, 1), Errors.BAD_TARGET);
        expectError(breakDeal(game, 99), Errors.BAD_TARGET);
        expectError(breakDeal(game, undefined), Errors.BAD_TARGET);
    });
});
