const { assert } = require('chai');
const ZoneStore = require('../../src/state/ZoneStore');
const EventLog = require('../../src/rules/EventLog');
const RandomNumberGen = require('../../src/utils/RandomNumberGen');

const buildZones = (zoneIds) => {
    const zones = new ZoneStore();
    for (const zoneId of zoneIds) {
        zones.addZone(zoneId);
    }
    return zones;
};

describe('ZoneStore', () => {
    describe('zones', () => {
        it('refuses to add a zone twice', () => {
            const zones = buildZones(['deck']);

            assert.throws(() => zones.addZone('deck'), /already exists/);
        });

        it('hasZone tells whether a zone exists', () => {
            const zones = buildZones(['deck']);

            assert.isTrue(zones.hasZone('deck'));
            assert.isFalse(zones.hasZone('hand:1'));
        });

        it('removeZone removes an empty zone', () => {
            const zones = buildZones(['collection:1']);
            zones.removeZone('collection:1');

            assert.isFalse(zones.hasZone('collection:1'));
        });

        it('removeZone throws when the zone still holds cards', () => {
            const zones = buildZones(['collection:1']);
            zones.move(1, 'collection:1', new EventLog());

            assert.throws(() => zones.removeZone('collection:1'), /still holds/);
        });

        it('removeZone throws on a missing zone', () => {
            const zones = new ZoneStore();

            assert.throws(() => zones.removeZone('collection:1'), /No zone/);
        });

        it('zoneIdsOfKind lists the zones of one kind in the order added', () => {
            const zones = buildZones(['deck', 'collection:4', 'hand:1', 'collection:1']);

            assert.deepEqual(zones.zoneIdsOfKind('collection'), ['collection:4', 'collection:1']);
            assert.deepEqual(zones.zoneIdsOfKind('bank'), []);
        });

        it('zoneIdsOfKind does not match a kind that only starts the same way', () => {
            const zones = buildZones(['hand:1', 'handy:1']);

            assert.deepEqual(zones.zoneIdsOfKind('hand'), ['hand:1']);
        });
    });

    describe('move', () => {
        it('places an unplaced card and emits cardMoved from null', () => {
            const zones = buildZones(['deck']);
            const events = new EventLog();
            zones.move(7, 'deck', events);

            assert.equal(zones.whereIs(7), 'deck');
            assert.deepEqual(events.flush(), [{ type: 'cardMoved', cardId: 7, from: null, to: 'deck' }]);
        });

        it('moves a card out of its old zone onto the top of the new one', () => {
            const zones = buildZones(['hand:1', 'bank:1']);
            const events = new EventLog();
            zones.move(1, 'hand:1', events);
            zones.move(2, 'hand:1', events);
            zones.move(3, 'bank:1', events);
            events.flush();

            zones.move(1, 'bank:1', events);

            assert.deepEqual(zones.cardsIn('hand:1'), [2]);
            assert.deepEqual(zones.cardsIn('bank:1'), [3, 1]);
            assert.equal(zones.topCard('bank:1'), 1);
            assert.equal(zones.whereIs(1), 'bank:1');
            assert.deepEqual(events.flush(), [{ type: 'cardMoved', cardId: 1, from: 'hand:1', to: 'bank:1' }]);
        });

        it('throws when the target zone is missing, leaving the card where it was', () => {
            const zones = buildZones(['hand:1']);
            zones.move(1, 'hand:1', new EventLog());

            assert.throws(() => zones.move(1, 'bank:1', new EventLog()), /No zone called "bank:1"/);
            assert.equal(zones.whereIs(1), 'hand:1');
        });
    });

    describe('reading', () => {
        it('whereIs is null for a card never placed', () => {
            const zones = new ZoneStore();

            assert.isNull(zones.whereIs(99));
        });

        it('count and topCard describe a zone', () => {
            const zones = buildZones(['deck']);
            assert.equal(zones.count('deck'), 0);
            assert.isNull(zones.topCard('deck'));

            zones.move(1, 'deck', new EventLog());
            zones.move(2, 'deck', new EventLog());

            assert.equal(zones.count('deck'), 2);
            assert.equal(zones.topCard('deck'), 2);
        });

        // Ported from the old CardContainer tests (getBottomCards, getTopCards, pop).
        it('cardsIn lists bottom first, and taking the top card leaves the rest in order', () => {
            const zones = buildZones(['deck', 'hand:1']);
            for (let cardId = 1; cardId <= 5; cardId += 1) {
                zones.move(cardId, 'deck', new EventLog());
            }

            assert.deepEqual(zones.cardsIn('deck').slice(0, 2), [1, 2], 'bottom cards');
            assert.deepEqual(zones.cardsIn('deck').slice(-2), [4, 5], 'top cards');

            zones.move(zones.topCard('deck'), 'hand:1', new EventLog());

            assert.deepEqual(zones.cardsIn('deck'), [1, 2, 3, 4]);
            assert.deepEqual(zones.cardsIn('hand:1'), [5]);
        });

        it('cardsIn returns a copy', () => {
            const zones = buildZones(['deck']);
            zones.move(1, 'deck', new EventLog());
            zones.cardsIn('deck').push(2);

            assert.deepEqual(zones.cardsIn('deck'), [1]);
        });

        it('reading a missing zone throws', () => {
            const zones = new ZoneStore();

            assert.throws(() => zones.cardsIn('hand:1'), /No zone/);
            assert.throws(() => zones.count('hand:1'), /No zone/);
            assert.throws(() => zones.topCard('hand:1'), /No zone/);
        });
    });

    describe('shuffle', () => {
        // A deck of cards 1-10, bottom first.
        const buildDeck = () => {
            const zones = buildZones(['deck']);
            for (let cardId = 1; cardId <= 10; cardId += 1) {
                zones.move(cardId, 'deck', new EventLog());
            }
            return zones;
        };

        it('reorders the zone, keeping the same cards and their locations', () => {
            const zones = buildDeck();

            zones.shuffle('deck', new RandomNumberGen('test'));

            const shuffled = zones.cardsIn('deck');
            assert.notDeepEqual(shuffled, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
            assert.sameMembers(shuffled, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
            assert.equal(zones.whereIs(4), 'deck');
        });

        it('gives the same order for the same seed', () => {
            const first = buildDeck();
            const again = buildDeck();

            first.shuffle('deck', new RandomNumberGen('test'));
            again.shuffle('deck', new RandomNumberGen('test'));

            assert.deepEqual(again.cardsIn('deck'), first.cardsIn('deck'));
        });
    });
});
