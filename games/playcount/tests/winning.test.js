import { assert } from 'chai';
import { PlayCountErrors } from '../src/index.js';
import {
    startPlayCount,
    moveCardForTests,
    emptyZoneForTests,
    buildPileForTests,
    setHandForTests,
    playCard,
    discard,
    expectOk,
    expectRefused,
} from './helpers.js';

// Leaves the player's stock pile holding only one card with this key. Returns its id.
const leaveOneStockCard = (runtime, playerId, key) => {
    emptyZoneForTests(runtime, `stock:${playerId}`, 'deck');
    return moveCardForTests(runtime, key, 'deck', `stock:${playerId}`);
};

describe('PlayCount: winning', () => {
    it('ends the match the moment a player empties their stock pile', () => {
        const runtime = startPlayCount({ players: [1, 2, 3] });
        const lastCard = leaveOneStockCard(runtime, 1, 'NUMBER_1');

        expectOk(playCard(runtime, 1, lastCard, 2));

        assert.deepEqual(runtime.outcome(), { winners: [1], scores: { 1: 0, 2: 30, 3: 30 } });
        assert.deepEqual(runtime.view(3).outcome, runtime.outcome());
        assert.isNull(runtime.view(3).turn.phase);
    });

    it('refuses every command once the match is over, and offers none', () => {
        const runtime = startPlayCount();
        const lastCard = leaveOneStockCard(runtime, 1, 'WILD');
        const [handCard] = setHandForTests(runtime, 1, ['NUMBER_4']);

        expectOk(playCard(runtime, 1, lastCard, 1));

        expectRefused(discard(runtime, 1, handCard, 1), PlayCountErrors.GAME_OVER);
        assert.deepEqual(runtime.legalActions(1), []);
        assert.deepEqual(runtime.legalActions(2), []);
    });

    it('wins with a stock card that completes a build pile', () => {
        const runtime = startPlayCount();
        buildPileForTests(runtime, 4, 11);
        const lastCard = leaveOneStockCard(runtime, 1, 'NUMBER_12');

        expectOk(playCard(runtime, 1, lastCard, 4));

        assert.deepEqual(runtime.outcome().winners, [1]);
    });

    it('doesn\'t end the match while the stock pile still holds cards', () => {
        const runtime = startPlayCount();
        moveCardForTests(runtime, 'NUMBER_9', 'deck', 'stock:1');
        const top = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'stock:1');

        expectOk(playCard(runtime, 1, top, 1));

        assert.isNull(runtime.outcome());
        assert.isNull(runtime.view(1).outcome);
    });

    it('lets the second player win too', () => {
        const runtime = startPlayCount({ options: { stockSize: 2 } });
        const [handCard] = setHandForTests(runtime, 1, ['NUMBER_8']);
        const lastCard = leaveOneStockCard(runtime, 2, 'NUMBER_1');
        expectOk(discard(runtime, 1, handCard, 1));

        expectOk(playCard(runtime, 2, lastCard, 3));

        assert.deepEqual(runtime.outcome(), { winners: [2], scores: { 1: 2, 2: 0 } });
    });
});
