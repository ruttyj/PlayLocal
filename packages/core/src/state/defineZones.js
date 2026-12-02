import { viewCard } from '../cards/Card.js';
import { CoreEvent } from '../protocol/events.js';

// A game's zone layout: every kind of zone it has, who may see into it, and which zones exist
// from the start. Views and event redaction are built from it, so who-sees-what is stated once.
//
//   defineZones({
//       deck:       { visibility: 'hidden' },                       // one zone: 'deck'
//       build:      { visibility: 'public', count: 4 },             // 'build:1' .. 'build:4'
//       hand:       { visibility: 'owner', perPlayer: true },       // 'hand:<playerId>'
//       stock:      { visibility: 'topCard', perPlayer: true },     // 'stock:<playerId>'
//       discard:    { visibility: 'public', perPlayer: true, count: 4 }, // 'discard:<playerId>:1' ..
//       collection: { visibility: 'public', dynamic: true },        // made by the game as needed
//   })
//
// A zone's kind is its id up to the first ':', so every zone of a kind shares its visibility.
// Visibility:
//   public   everyone sees every card
//   owner    the owning player sees every card, everyone else only the count (perPlayer only)
//   hidden   everyone sees only the count (a face-down deck)
//   topCard  everyone sees the top card and the count (a stock pile with its top card face up)
// Shared kinds (neither perPlayer nor dynamic) are made by addSharedZones, perPlayer kinds by
// addPlayerZones, and dynamic kinds by the game itself (ZoneStore.addZone) whenever it needs one.

const Visibility = Object.freeze({
    PUBLIC: 'public',
    OWNER: 'owner',
    HIDDEN: 'hidden',
    TOP_CARD: 'topCard',
});

const VISIBILITIES = Object.values(Visibility);

// --- Zone ids -----------------------------------------------------------

const kindOf = (zoneId) => {
    return zoneId.split(':')[0];
};

// 'hand' -> ['hand'] or, with count 3, ['hand:1', 'hand:2', 'hand:3'].
const numberedZoneIds = (prefix, count) => {
    if (count === 1) {
        return [prefix];
    }

    const zoneIds = [];
    for (let number = 1; number <= count; number += 1) {
        zoneIds.push(`${prefix}:${number}`);
    }
    return zoneIds;
};

// --- Checking the declaration -------------------------------------------

const checkKind = (kind, declaration) => {
    if (kind === '' || kind.includes(':')) {
        throw new Error(`Zone kind "${kind}" must be a non-empty name without ':'`);
    }
    if (typeof declaration !== 'object' || declaration === null) {
        throw new Error(`Zone kind "${kind}" needs a declaration object`);
    }
    if (!VISIBILITIES.includes(declaration.visibility)) {
        throw new Error(`Zone kind "${kind}" needs a visibility: one of ${VISIBILITIES.join(', ')}`);
    }
    if (declaration.perPlayer && declaration.dynamic) {
        throw new Error(`Zone kind "${kind}" can't be both perPlayer and dynamic`);
    }
    if (declaration.visibility === Visibility.OWNER && !declaration.perPlayer) {
        throw new Error(`Zone kind "${kind}" has owner visibility, so it must be perPlayer`);
    }

    const count = declaration.count;
    if (count !== undefined && (!Number.isInteger(count) || count < 1 || declaration.dynamic)) {
        throw new Error(`Zone kind "${kind}": count must be a whole number of at least 1, and not on a dynamic kind`);
    }
};

const normaliseKind = (declaration) => {
    return Object.freeze({
        visibility: declaration.visibility,
        perPlayer: Boolean(declaration.perPlayer),
        dynamic: Boolean(declaration.dynamic),
        count: declaration.count || 1,
    });
};

// --- Layout -------------------------------------------------------------

class ZoneLayout {
    constructor(kinds) {
        this._kinds = new Map();
        for (const [kind, declaration] of Object.entries(kinds)) {
            this._kinds.set(kind, normaliseKind(declaration));
        }

        // Bound, so a definition can list it directly: redactEvents: layout.redactEvents.
        this.redactEvents = (events, viewerId) => {
            return this._redactEvents(events, viewerId);
        };
        Object.freeze(this);
    }

    // --- Making zones ---------------------------------------------------

    // Adds every shared zone. Call once, when the state is built.
    addSharedZones(zones) {
        for (const [kind, declaration] of this._kinds) {
            const isShared = !declaration.perPlayer && !declaration.dynamic;
            if (isShared) {
                numberedZoneIds(kind, declaration.count).forEach(zoneId => zones.addZone(zoneId));
            }
        }
    }

    // Adds every zone one player has. Call when the player takes their seat.
    addPlayerZones(zones, playerId) {
        for (const [kind, declaration] of this._kinds) {
            if (declaration.perPlayer) {
                this.playerZoneIds(kind, playerId).forEach(zoneId => zones.addZone(zoneId));
            }
        }
    }

    // The ids of one player's zones of a perPlayer kind: ['hand:2'], or with count 4
    // ['discard:2:1', ..., 'discard:2:4'].
    playerZoneIds(kind, playerId) {
        const declaration = this._declarationOf(kind);
        if (!declaration.perPlayer) {
            throw new Error(`Zone kind "${kind}" isn't perPlayer`);
        }
        return numberedZoneIds(`${kind}:${playerId}`, declaration.count);
    }

    // --- Who sees what --------------------------------------------------

    visibilityOf(zoneId) {
        return this._declarationOf(kindOf(zoneId)).visibility;
    }

    // The player a perPlayer zone belongs to, or null for any other zone.
    ownerOf(zoneId) {
        if (!this._declarationOf(kindOf(zoneId)).perPlayer) {
            return null;
        }
        return Number(zoneId.split(':')[1]);
    }

    // True when the viewer can't see every card in the zone. A topCard zone counts as hidden:
    // only its top card shows.
    isHiddenFrom(zoneId, viewerId) {
        const visibility = this.visibilityOf(zoneId);
        if (visibility === Visibility.PUBLIC) {
            return false;
        }
        if (visibility === Visibility.OWNER) {
            return this.ownerOf(zoneId) !== viewerId;
        }
        return true;
    }

    // --- Views ----------------------------------------------------------

    // One zone as the viewer may see it. table: { zones: ZoneStore, cards: CardStore }, usually
    // the game state. Returns { count, cards } when the viewer sees every card (bottom first),
    // { count, top } for a topCard zone (top: the card, or null when empty), else { count }.
    viewZone(table, zoneId, viewerId) {
        const count = table.zones.count(zoneId);
        if (!this.isHiddenFrom(zoneId, viewerId)) {
            const cards = table.zones.cardsIn(zoneId).map(cardId => viewCard(table.cards.get(cardId)));
            return { count, cards };
        }
        if (this.visibilityOf(zoneId) === Visibility.TOP_CARD) {
            return { count, top: viewTopCard(table, zoneId) };
        }
        return { count };
    }

    // Every zone in the table as the viewer may see it: { zoneId: viewZone(...) }. A game's
    // view is usually this plus its own extras (scores, whose turn it is).
    viewFor(table, viewerId) {
        const view = {};
        for (const zoneId of table.zones.zoneIds()) {
            view[zoneId] = this.viewZone(table, zoneId, viewerId);
        }
        return view;
    }

    // --- Internal -------------------------------------------------------

    _declarationOf(kind) {
        const declaration = this._kinds.get(kind);
        if (!declaration) {
            throw new Error(`No zone kind "${kind}" in the layout`);
        }
        return declaration;
    }

    // A card moving between two places the viewer can't see is sent without its id: card ids
    // are handed out in deck order, so an id gives its card away. Leaving a topCard zone counts
    // as seen (the card was its visible top); arriving in one doesn't (a stock pile is dealt
    // face down). from is null when a card is first placed.
    _redactCardMoved(event, viewerId) {
        const fromIsSeen = event.from !== null
            && (!this.isHiddenFrom(event.from, viewerId) || this.visibilityOf(event.from) === Visibility.TOP_CARD);
        const toIsSeen = !this.isHiddenFrom(event.to, viewerId);
        if (fromIsSeen || toIsSeen) {
            return event;
        }
        return { ...event, cardId: null };
    }

    // Whether an event that happens inside one zone, such as a card in a hand changing, names
    // that zone (as zoneId) and the viewer can't see it. Such an event isn't sent to them at
    // all: even a redacted copy would say what kind of card is hidden there.
    _isInZoneHiddenFrom(event, viewerId) {
        const namesItsZone = typeof event.zoneId === 'string';
        return namesItsZone && this.isHiddenFrom(event.zoneId, viewerId);
    }

    // The events of one dispatch as the viewer may see them: cardMoved events are redacted,
    // events inside a zone the viewer can't see are dropped, the rest pass through. Returns a new
    // list and leaves the given one alone, so the same events can be redacted for every player.
    _redactEvents(events, viewerId) {
        const redacted = [];
        for (const event of events) {
            if (event.type === CoreEvent.CARD_MOVED) {
                redacted.push(this._redactCardMoved(event, viewerId));
            } else if (!this._isInZoneHiddenFrom(event, viewerId)) {
                redacted.push(event);
            }
        }
        return redacted;
    }
}

const viewTopCard = (table, zoneId) => {
    const topCardId = table.zones.topCard(zoneId);
    if (topCardId === null) {
        return null;
    }
    return viewCard(table.cards.get(topCardId));
};

// Checks the declaration and builds the layout. Throws on a malformed declaration, so a
// mistake shows up when the game module loads.
const defineZones = (kinds) => {
    if (typeof kinds !== 'object' || kinds === null || Object.keys(kinds).length === 0) {
        throw new Error('defineZones needs at least one zone kind');
    }
    for (const [kind, declaration] of Object.entries(kinds)) {
        checkKind(kind, declaration);
    }
    return new ZoneLayout(kinds);
};

export { defineZones, ZoneLayout, Visibility };
