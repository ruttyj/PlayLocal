import { CoreEvent } from '../protocol/events.js';

// Every card is in exactly one named zone (A3). Zone ids are strings chosen by the game:
// a plain name for a shared zone ('deck', 'discard') or '<kind>:<id>' for one of many
// ('hand:<playerId>').
// move() is the only way a card changes place, so a card can't be lost or be in two zones.
// Asking about a zone that doesn't exist throws: guards have already checked the command,
// so a missing zone is a programming error, not a player mistake.
class ZoneStore {
    constructor() {
        this._zones = new Map();     // zoneId -> card ids in order (last = top)
        this._locations = new Map(); // cardId -> zoneId
    }

    // --- Zones ------------------------------------------------------------

    addZone(zoneId) {
        if (this._zones.has(zoneId)) {
            throw new Error(`Zone "${zoneId}" already exists`);
        }
        this._zones.set(zoneId, []);
    }

    hasZone(zoneId) {
        return this._zones.has(zoneId);
    }

    // Only an empty zone can go, so removing one can never lose a card.
    removeZone(zoneId) {
        const zone = this._getZone(zoneId);
        if (zone.length > 0) {
            throw new Error(`Zone "${zoneId}" still holds ${zone.length} card(s)`);
        }
        this._zones.delete(zoneId);
    }

    // The ids of every zone, in the order they were added.
    zoneIds() {
        return [...this._zones.keys()];
    }

    // The ids of every zone of one kind, in the order they were added:
    // zoneIdsOfKind('hand') -> ['hand:1', 'hand:4'].
    zoneIdsOfKind(kind) {
        const prefix = `${kind}:`;
        const zoneIds = [];
        for (const zoneId of this._zones.keys()) {
            if (zoneId.startsWith(prefix)) {
                zoneIds.push(zoneId);
            }
        }
        return zoneIds;
    }

    // --- Cards ------------------------------------------------------------

    // The zone holding the card, or null when it hasn't been placed anywhere yet.
    whereIs(cardId) {
        return this._locations.get(cardId) || null;
    }

    // A copy, bottom first, so callers can't change the zone behind the store's back.
    cardsIn(zoneId) {
        return [...this._getZone(zoneId)];
    }

    count(zoneId) {
        return this._getZone(zoneId).length;
    }

    // The top (last) card of a zone, or null when it's empty.
    topCard(zoneId) {
        const zone = this._getZone(zoneId);
        if (zone.length === 0) {
            return null;
        }
        return zone[zone.length - 1];
    }

    // Puts the card on top of toZoneId and emits cardMoved. from is null when the
    // card wasn't in any zone before (first placed in the deck).
    move(cardId, toZoneId, events) {
        const toZone = this._getZone(toZoneId);
        const fromZoneId = this.whereIs(cardId);
        if (fromZoneId) {
            removeCardId(this._getZone(fromZoneId), cardId);
        }

        toZone.push(cardId);
        this._locations.set(cardId, toZoneId);
        events.emit(CoreEvent.CARD_MOVED, { cardId, from: fromZoneId, to: toZoneId });
    }

    // Reorders a zone in place (Fisher-Yates) with the game's seeded RandomNumberGen, so the
    // same seed always gives the same order. No event: the order of a face-down pile is
    // exactly what clients must not learn.
    shuffle(zoneId, rng) {
        const zone = this._getZone(zoneId);
        for (let index = zone.length - 1; index > 0; index -= 1) {
            const swapIndex = rng.randIntBetween(0, index);
            const card = zone[index];
            zone[index] = zone[swapIndex];
            zone[swapIndex] = card;
        }
    }

    _getZone(zoneId) {
        const zone = this._zones.get(zoneId);
        if (!zone) {
            throw new Error(`No zone called "${zoneId}"`);
        }
        return zone;
    }
}

const removeCardId = (cardIds, cardId) => {
    const index = cardIds.indexOf(cardId);
    cardIds.splice(index, 1);
};

export default ZoneStore;
