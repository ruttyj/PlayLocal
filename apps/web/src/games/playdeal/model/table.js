// What the table shows about players, districts and the turn, worked out from the view. These
// are display figures only (a bank total, a district's rent); the server decides every move.
import {
    AMBIGUOUS_SET,
    cardValue,
    definitionOf,
    districtColor,
    districtName,
    districtSize,
    isProperty,
} from './cards.js';

// --- Districts -----------------------------------------------------------------

function propertyCards(view, collection) {
    return collection.cards.filter((card) => isProperty(view, card));
}

function buildingRent(view, collection) {
    let total = 0;
    for (const card of collection.cards) {
        const building = definitionOf(view, card).building;
        if (building) {
            total += building.rentIncrease;
        }
    }
    return total;
}

/**
 * A district's rent now: its set's rent for the property count (a set holding more cards than
 * its size, made with super wilds, charges as full) plus its buildings. 0 with no district yet.
 */
export function collectionRent(view, collection) {
    const rentTable = view.propertySets[collection.set]?.rent;
    if (!rentTable) {
        return 0;
    }

    const counted = Math.min(propertyCards(view, collection).length, districtSize(view, collection.set));
    return (rentTable[counted] ?? 0) + buildingRent(view, collection);
}

/** { id, set, name, color, count, size, isComplete, rent, buildings } for one collection. */
export function describeCollection(view, collection) {
    const buildings = collection.cards.filter((card) => !isProperty(view, card));
    return {
        id: collection.id,
        set: collection.set,
        name: districtName(view, collection.set),
        color: districtColor(view, collection.set),
        count: propertyCards(view, collection).length,
        size: collection.set === AMBIGUOUS_SET ? 0 : districtSize(view, collection.set),
        isComplete: collection.isComplete,
        rent: collectionRent(view, collection),
        buildings,
    };
}

// --- Players -------------------------------------------------------------------

export function bankTotal(view, player) {
    let total = 0;
    for (const card of player.bank) {
        total += cardValue(view, card);
    }
    return total;
}

export function completeCount(player) {
    return player.collections.filter((collection) => collection.isComplete).length;
}

export function playerOf(view, playerId) {
    return view.players.find((player) => player.id === playerId) ?? null;
}

/** The other players in turn order, starting with whoever plays after the viewer. */
export function opponentsInTurnOrder(view, viewerId) {
    const ids = view.players.map((player) => player.id);
    const viewerIndex = ids.indexOf(viewerId);
    const opponents = [];
    for (let step = 1; step <= ids.length; step += 1) {
        const player = view.players[(viewerIndex + step + ids.length) % ids.length];
        if (player.id !== viewerId) {
            opponents.push(player);
        }
    }
    return opponents;
}

// --- Turn ----------------------------------------------------------------------

/** { playerId, phase, playsLeft } or null before the game starts. */
export function turnInfo(view) {
    if (!view.turn) {
        return null;
    }
    return {
        playerId: view.turn.playerId,
        phase: view.turn.phase,
        playsLeft: Math.max(view.settings.actionsPerTurn - view.turn.actionsUsed, 0),
    };
}

// --- Requests ------------------------------------------------------------------

export function openRequests(view) {
    return view.requests.filter((request) => request.status === 'open');
}

/** The open requests waiting on this player, oldest first. */
export function requestsWaitingOn(view, playerId) {
    return openRequests(view).filter((request) => request.respondentId === playerId);
}

/** The agreed requests whose paid or taken cards still wait for their author to place them. */
export function requestsToPlace(view) {
    const placing = [];
    for (const pending of view.pending) {
        const request = view.requests.find((candidate) => candidate.id === pending.requestId);
        if (request && request.status === 'agreed' && pending.cards.length > 0) {
            placing.push({ request, cards: pending.cards });
        }
    }
    return placing;
}
