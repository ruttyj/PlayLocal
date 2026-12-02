import { assert } from 'chai';
import { defineZones, ZoneStore, CardStore, EventLog, CoreEvent } from '../../src/index.js';

// A Skip-Bo shaped table: a hidden deck, four shared build piles, and per player a hand, a
// stock pile showing its top card and four public discard piles.
const layout = defineZones({
    deck: { visibility: 'hidden' },
    build: { visibility: 'public', count: 4 },
    hand: { visibility: 'owner', perPlayer: true },
    stock: { visibility: 'topCard', perPlayer: true },
    discard: { visibility: 'public', perPlayer: true, count: 4 },
    trick: { visibility: 'public', dynamic: true },
});

const DEFINITIONS = { ONE: {}, TWO: {} };

// Players 1 and 2 seated; cards 1-4 in the deck, bottom first.
const buildTable = () => {
    const table = { zones: new ZoneStore(), cards: new CardStore(DEFINITIONS, { ONE: 2, TWO: 2 }) };
    layout.addSharedZones(table.zones);
    layout.addPlayerZones(table.zones, 1);
    layout.addPlayerZones(table.zones, 2);

    const events = new EventLog();
    for (const cardId of table.cards.ids()) {
        table.zones.move(cardId, 'deck', events);
    }
    return { table, events };
};

describe('defineZones', () => {
    describe('declaring', () => {
        it('refuses malformed kinds', () => {
            assert.throws(() => defineZones({}), /at least one/);
            assert.throws(() => defineZones({ 'a:b': { visibility: 'public' } }), /without ':'/);
            assert.throws(() => defineZones({ deck: { visibility: 'secret' } }), /visibility/);
            assert.throws(() => defineZones({ deck: null }), /declaration/);
            assert.throws(() => defineZones({ hand: { visibility: 'owner' } }), /perPlayer/);
            assert.throws(() => defineZones({ pile: { visibility: 'public', perPlayer: true, dynamic: true } }), /both/);
            assert.throws(() => defineZones({ pile: { visibility: 'public', count: 0 } }), /count/);
            assert.throws(() => defineZones({ pile: { visibility: 'public', dynamic: true, count: 2 } }), /count/);
        });
    });

    describe('making zones', () => {
        it('adds shared zones once and each player\'s zones as they sit down', () => {
            const { table } = buildTable();

            assert.deepEqual(table.zones.zoneIds(), [
                'deck', 'build:1', 'build:2', 'build:3', 'build:4',
                'hand:1', 'stock:1', 'discard:1:1', 'discard:1:2', 'discard:1:3', 'discard:1:4',
                'hand:2', 'stock:2', 'discard:2:1', 'discard:2:2', 'discard:2:3', 'discard:2:4',
            ]);
        });

        it('names one player\'s zones of a kind, and only for perPlayer kinds', () => {
            assert.deepEqual(layout.playerZoneIds('hand', 3), ['hand:3']);
            assert.deepEqual(layout.playerZoneIds('discard', 3), ['discard:3:1', 'discard:3:2', 'discard:3:3', 'discard:3:4']);
            assert.throws(() => layout.playerZoneIds('build', 3), /isn't perPlayer/);
        });
    });

    describe('who sees what', () => {
        it('reads visibility and owner from the zone\'s kind', () => {
            assert.equal(layout.visibilityOf('discard:2:3'), 'public');
            assert.equal(layout.ownerOf('discard:2:3'), 2);
            assert.equal(layout.ownerOf('hand:1'), 1);
            assert.isNull(layout.ownerOf('build:1'));
            assert.isNull(layout.ownerOf('trick:7'));
            assert.throws(() => layout.visibilityOf('nowhere'), /No zone kind "nowhere"/);
        });

        it('hides the deck, other hands and stock piles; public zones and your own hand show', () => {
            assert.isTrue(layout.isHiddenFrom('deck', 1));
            assert.isTrue(layout.isHiddenFrom('hand:2', 1));
            assert.isTrue(layout.isHiddenFrom('stock:1', 1), 'only the top of a stock pile shows');
            assert.isFalse(layout.isHiddenFrom('hand:1', 1));
            for (const zoneId of ['build:1', 'discard:2:1', 'trick:4']) {
                assert.isFalse(layout.isHiddenFrom(zoneId, 1), zoneId);
            }
        });
    });

    describe('views', () => {
        it('shows cards, counts or the top card by visibility', () => {
            const { table, events } = buildTable();
            table.zones.move(1, 'hand:2', events);
            table.zones.move(2, 'stock:2', events);
            table.zones.move(3, 'stock:2', events);

            assert.deepEqual(layout.viewZone(table, 'hand:2', 2), { count: 1, cards: [{ id: 1, key: 'ONE' }] });
            assert.deepEqual(layout.viewZone(table, 'hand:2', 1), { count: 1 });
            assert.deepEqual(layout.viewZone(table, 'deck', 1), { count: 1 });
            assert.deepEqual(layout.viewZone(table, 'stock:2', 1), { count: 2, top: { id: 3, key: 'TWO' } });
            assert.deepEqual(layout.viewZone(table, 'stock:1', 1), { count: 0, top: null });
        });

        it('viewFor shows every zone, with no hidden card id anywhere', () => {
            const { table, events } = buildTable();
            table.zones.move(1, 'hand:2', events);
            table.zones.addZone('trick:1');
            table.zones.move(2, 'trick:1', events);

            const view = layout.viewFor(table, 1);

            assert.hasAllKeys(view, table.zones.zoneIds());
            assert.deepEqual(view['trick:1'], { count: 1, cards: [{ id: 2, key: 'ONE' }] });
            assert.notInclude(JSON.stringify(view), '"id":1', 'card 1 is in player 2\'s hand');
            assert.notInclude(JSON.stringify(view), '"id":4', 'card 4 is in the deck');
        });
    });

    describe('redactEvents', () => {
        const moved = (cardId, from, to) => {
            return { type: CoreEvent.CARD_MOVED, cardId, from, to };
        };

        it('hides a card moving between places the viewer can\'t see', () => {
            const events = [moved(1, 'deck', 'hand:2'), moved(2, null, 'deck')];

            assert.deepEqual(layout.redactEvents(events, 1), [
                moved(null, 'deck', 'hand:2'),
                moved(null, null, 'deck'),
            ]);
            assert.deepEqual(layout.redactEvents(events, 2)[0], moved(1, 'deck', 'hand:2'));
        });

        it('shows a card arriving somewhere public or leaving a stock pile\'s top', () => {
            const events = [moved(1, 'hand:2', 'build:1'), moved(2, 'stock:2', 'hand:2')];

            assert.deepEqual(layout.redactEvents(events, 1), events);
        });

        it('hides a card dealt face down onto a stock pile', () => {
            assert.deepEqual(layout.redactEvents([moved(3, 'deck', 'stock:1')], 1), [moved(null, 'deck', 'stock:1')]);
        });

        it('passes other events through and leaves the given list alone', () => {
            const events = [{ type: 'turnStarted', playerId: 1 }, moved(1, 'deck', 'hand:2')];
            const before = structuredClone(events);

            const redacted = layout.redactEvents(events, 1);

            assert.deepEqual(events, before);
            assert.strictEqual(redacted[0], events[0]);
        });

        it('drops an event inside a zone the viewer can\'t see, and only for them', () => {
            const flipped = { type: 'cardFlipped', cardId: 1, zoneId: 'hand:2', side: 'red' };
            const events = [flipped, { type: 'turnStarted', playerId: 2 }];

            assert.deepEqual(layout.redactEvents(events, 1), [{ type: 'turnStarted', playerId: 2 }]);
            assert.deepEqual(layout.redactEvents(events, 2), events);
        });

        it('passes an event inside a zone everyone sees', () => {
            const flipped = { type: 'cardFlipped', cardId: 1, zoneId: 'build:1', side: 'red' };

            assert.deepEqual(layout.redactEvents([flipped], 1), [flipped]);
        });
    });
});
