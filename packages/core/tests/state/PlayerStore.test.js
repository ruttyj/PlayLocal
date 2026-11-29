import { assert } from 'chai';
import PlayerStore from '../../src/state/PlayerStore.js';

describe('PlayerStore', () => {
    it('gives out ids from 1 in join order', () => {
        const players = new PlayerStore();

        assert.equal(players.add(), 1);
        assert.equal(players.add(), 2);
        assert.deepEqual(players.ids(), [1, 2]);
        assert.equal(players.count(), 2);
    });

    it('has tells whether a player joined', () => {
        const players = new PlayerStore();
        players.add();

        assert.isTrue(players.has(1));
        assert.isFalse(players.has(2));
    });

    it('seats players with the ids given, and gives out the next free id after them', () => {
        const players = new PlayerStore();

        players.add(3);
        players.add(1);

        assert.deepEqual(players.ids(), [3, 1]);
        assert.equal(players.add(), 4);
        assert.throws(() => players.add(3), /already in the game/);
    });

    it('ids returns a copy', () => {
        const players = new PlayerStore();
        players.add();
        players.ids().push(5);

        assert.deepEqual(players.ids(), [1]);
    });
});
