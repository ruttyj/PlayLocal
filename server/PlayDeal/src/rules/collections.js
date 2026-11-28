const { AMBIGUOUS_SET } = require('../cards/definitions');
const { getSetSize, PROPERTY_SETS } = require('../cards/propertySets');
const { Errors } = require('../protocol/errors');
const { Event } = require('../protocol/events');
const { Stage } = require('../protocol/stages');
const { error } = require('./result');

// Property collections (A3). A collection is an owner in CollectionStore plus a
// 'collection:<id>' zone holding its cards. Its set is never stored: it is worked out from the
// cards each time, so it can't drift from them after a move or a flip.
//
// Super wild cards keep the ambiguous set wherever they are and take on the set of the
// collection they sit in. A collection holding only super wilds is ambiguous, and any property
// card fits it.
//
// Houses and hotels (buildings) sit in the zone of the complete set they were added to. They
// have no set and don't count as properties.

// --- Reading collections ----------------------------------------------

const collectionZoneId = (collectionId) => {
    return `collection:${collectionId}`;
};

// 'collection:4' -> 4; null for any other zone (or no zone at all).
const collectionIdOfZone = (zoneId) => {
    const isCollectionZone = typeof zoneId === 'string' && zoneId.startsWith('collection:');
    if (!isCollectionZone) {
        return null;
    }
    return Number(zoneId.slice('collection:'.length));
};

// A command without a collectionId (undefined or null) asks for a new collection.
const isNewCollection = (collectionId) => {
    return collectionId === undefined || collectionId === null;
};

// The collection holding the card, or null when it is somewhere else.
const collectionOfCard = (state, cardId) => {
    return collectionIdOfZone(state.zones.whereIs(cardId));
};

const isSuperWild = (card) => {
    return card.hasTag('superWildProperty');
};

const isBuilding = (card) => {
    return Boolean(card.definition.building);
};

// The activeSet of the first card with a definite set, else AMBIGUOUS_SET. Buildings have no
// set (activeSet null) and are skipped.
const collectionSet = (state, collectionId) => {
    for (const cardId of state.zones.cardsIn(collectionZoneId(collectionId))) {
        const activeSet = state.cards.get(cardId).activeSet;
        const isDefiniteSet = activeSet !== null && activeSet !== AMBIGUOUS_SET;
        if (isDefiniteSet) {
            return activeSet;
        }
    }
    return AMBIGUOUS_SET;
};

// The houses and hotels on the collection, oldest first.
const buildingIdsIn = (state, collectionId) => {
    return state.zones.cardsIn(collectionZoneId(collectionId))
        .filter(cardId => isBuilding(state.cards.get(cardId)));
};

// Wild cards count towards the set size as well as normal ones (old engine behaviour), so a
// brown wild plus a super wild is a full brown set.
const propertyCount = (state, collectionId) => {
    let count = 0;
    for (const cardId of state.zones.cardsIn(collectionZoneId(collectionId))) {
        if (state.cards.get(cardId).hasTag('property')) {
            count += 1;
        }
    }
    return count;
};

// A complete collection refuses more cards, but an ambiguous one can still overfill: two super
// wilds plus a brown card make three browns. So "at least" rather than "exactly".
const isComplete = (state, collectionId) => {
    const set = collectionSet(state, collectionId);
    if (set === AMBIGUOUS_SET) {
        return false;
    }
    return propertyCount(state, collectionId) >= getSetSize(set);
};

// A complete collection takes no more property cards, super wilds included: the player starts a
// new collection instead, as in the real game. Otherwise a card fits if it's a super wild, the
// collection is ambiguous (empty or super wilds only), or the card's active set is the
// collection's set.
const cardFits = (state, cardId, collectionId) => {
    if (isComplete(state, collectionId)) {
        return false;
    }

    const card = state.cards.get(cardId);
    if (isSuperWild(card)) {
        return true;
    }

    const set = collectionSet(state, collectionId);
    return set === AMBIGUOUS_SET || set === card.activeSet;
};

// --- Buildings --------------------------------------------------------

// A building's definition says what it needs from the set it goes on (building.requires):
//   fullSet           the set is complete
//   withTagsInSet     tags something in the set must have, e.g. a hotel needs a 'house'
//   withoutTagsInSet  tags nothing in the set may have, e.g. a second 'house', or 'transport'

// The tags of every card in the collection plus its set's own tags. Wild cards don't carry
// their set's tags, so a black set of wilds only counts as 'transport' through the set.
const tagsInCollection = (state, collectionId) => {
    const tags = new Set();
    for (const cardId of state.zones.cardsIn(collectionZoneId(collectionId))) {
        for (const tag of state.cards.get(cardId).definition.tags) {
            tags.add(tag);
        }
    }

    const set = collectionSet(state, collectionId);
    if (set !== AMBIGUOUS_SET) {
        for (const tag of PROPERTY_SETS[set].tags) {
            tags.add(tag);
        }
    }
    return tags;
};

// The first tag of requires.withTagsInSet the collection lacks, or null when it has them all.
const missingBaseTag = (requires, tags) => {
    for (const tag of requires.withTagsInSet || []) {
        if (!tags.has(tag)) {
            return tag;
        }
    }
    return null;
};

// Why the building can't be added to the collection, as a message, or null when it can.
const whyBuildingDoesntFit = (state, buildingCard, collectionId) => {
    const { kind, requires } = buildingCard.definition.building;
    if (requires.fullSet && !isComplete(state, collectionId)) {
        return `A ${kind} needs a complete set`;
    }

    const tags = tagsInCollection(state, collectionId);
    const missingTag = missingBaseTag(requires, tags);
    if (missingTag !== null) {
        return `A ${kind} needs a ${missingTag} on the set first`;
    }
    for (const tag of requires.withoutTagsInSet || []) {
        if (tags.has(tag)) {
            return `A ${kind} can't go on a set with a ${tag}`;
        }
    }
    return null;
};

// A building already on the collection stays while the set is still complete and what it was
// built on (a hotel's house) is still there. withoutTagsInSet isn't checked again: the
// building's own tag is in the set now.
const buildingStillStands = (state, buildingCard, collectionId) => {
    const requires = buildingCard.definition.building.requires;
    if (requires.fullSet && !isComplete(state, collectionId)) {
        return false;
    }
    return missingBaseTag(requires, tagsInCollection(state, collectionId)) === null;
};

// Buildings that no longer stand go to the collection owner's bank (D3 decision).
const moveFallenBuildingsToBank = (state, collectionId, events) => {
    const fallenIds = buildingIdsIn(state, collectionId).filter((cardId) => {
        return !buildingStillStands(state, state.cards.get(cardId), collectionId);
    });

    const bankZoneId = `bank:${state.collections.ownerOf(collectionId)}`;
    for (const cardId of fallenIds) {
        state.zones.move(cardId, bankZoneId, events);
    }
};

// --- Changing collections ---------------------------------------------

// Records a new collection for the owner, with its empty zone, and returns its id.
const createCollection = (state, ownerId) => {
    const collectionId = state.collections.create(ownerId);
    state.zones.addZone(collectionZoneId(collectionId));
    return collectionId;
};

// Collections only exist while they hold cards. collectionId may be null (the card didn't come
// from a collection), which does nothing.
const removeCollectionIfEmpty = (state, collectionId) => {
    if (collectionId === null) {
        return;
    }

    const zoneId = collectionZoneId(collectionId);
    if (state.zones.count(zoneId) > 0) {
        return;
    }
    state.zones.removeZone(zoneId);
    state.collections.remove(collectionId);
};

// Call after cards leave a collection. Buildings that no longer stand go to the owner's bank,
// then the collection is removed if that emptied it, so no collection is left holding only
// buildings. collectionId may be null (the cards didn't come from a collection), which does
// nothing.
const tidyCollection = (state, collectionId, events) => {
    if (collectionId === null) {
        return;
    }

    moveFallenBuildingsToBank(state, collectionId, events);
    removeCollectionIfEmpty(state, collectionId);
};

// Moves the card into the owner's collection, or into a new one when collectionId is missing
// (undefined or null). The collection the card left is tidied (tidyCollection).
// Returns the id of the collection the card is now in.
const putInCollection = (state, cardId, ownerId, collectionId, events) => {
    const fromCollectionId = collectionOfCard(state, cardId);

    let toCollectionId = collectionId;
    if (isNewCollection(collectionId)) {
        toCollectionId = createCollection(state, ownerId);
    }

    state.zones.move(cardId, collectionZoneId(toCollectionId), events);
    tidyCollection(state, fromCollectionId, events);
    return toCollectionId;
};

// Hands a whole collection, buildings included, to another player as a new collection of
// theirs, and removes the old one. The cards move together without tidying in between, so
// the set never counts as broken on the way. Returns the new collection's id.
const giveCollectionTo = (state, collectionId, newOwnerId, events) => {
    const newCollectionId = createCollection(state, newOwnerId);
    for (const cardId of state.zones.cardsIn(collectionZoneId(collectionId))) {
        state.zones.move(cardId, collectionZoneId(newCollectionId), events);
    }

    removeCollectionIfEmpty(state, collectionId);
    return newCollectionId;
};

// --- Win check --------------------------------------------------------

// The set codes of the player's complete collections. Two full browns count once.
const completeSetCodes = (state, playerId) => {
    const codes = new Set();
    for (const collectionId of state.collections.idsOf(playerId)) {
        if (isComplete(state, collectionId)) {
            codes.add(collectionSet(state, collectionId));
        }
    }
    return codes;
};

// Call after anything changes the player's collections. With setsToWin complete sets of
// different codes, the game is finished and gameWon is emitted.
const checkForWin = (state, playerId, events) => {
    const completeCount = completeSetCodes(state, playerId).size;
    if (completeCount < state.settings.setsToWin) {
        return;
    }

    state.status.stage = Stage.FINISHED;
    state.status.winnerId = playerId;
    events.emit(Event.GAME_WON, { playerId });
};

// --- Guards -----------------------------------------------------------

// For commands with { cardId, collectionId? }: a missing collectionId means a new collection,
// which always belongs to the player. Otherwise it must be one of the player's collections.
const targetCollectionIsYours = (state, command) => {
    const collectionId = command.collectionId;
    if (isNewCollection(collectionId)) {
        return null;
    }

    if (!state.collections.has(collectionId)) {
        return error(Errors.BAD_TARGET, `There is no collection ${collectionId}`);
    }
    if (state.collections.ownerOf(collectionId) !== command.playerId) {
        return error(Errors.COLLECTION_NOT_YOURS, `Collection ${collectionId} is not yours`);
    }
    return null;
};

// For commands that must name one of the player's existing collections: { collectionId }.
const namedCollectionIsYours = (state, command) => {
    if (isNewCollection(command.collectionId)) {
        return error(Errors.BAD_COMMAND, 'Say which of your collections (collectionId)');
    }
    return targetCollectionIsYours(state, command);
};

// List after targetCollectionIsYours, so an existing collectionId is known to be valid.
const cardFitsTarget = (state, command) => {
    if (isNewCollection(command.collectionId)) {
        return null;
    }

    if (!cardFits(state, command.cardId, command.collectionId)) {
        const set = collectionSet(state, command.collectionId);
        return error(Errors.CARD_DOESNT_FIT, `Card ${command.cardId} doesn't fit a ${set} collection`);
    }
    return null;
};

// For commands with { cardId }: the card is in one of the sending player's collections.
const cardIsInOwnCollection = (state, command) => {
    const collectionId = collectionOfCard(state, command.cardId);
    const isOwn = collectionId !== null
        && state.collections.ownerOf(collectionId) === command.playerId;
    if (!isOwn) {
        return error(Errors.CARD_NOT_THERE, `Card ${command.cardId} is not in one of your collections`);
    }
    return null;
};

module.exports = {
    collectionZoneId,
    collectionOfCard,
    isSuperWild,
    isBuilding,
    collectionSet,
    buildingIdsIn,
    propertyCount,
    isComplete,
    cardFits,
    whyBuildingDoesntFit,
    createCollection,
    tidyCollection,
    putInCollection,
    giveCollectionTo,
    completeSetCodes,
    checkForWin,
    targetCollectionIsYours,
    namedCollectionIsYours,
    cardFitsTarget,
    cardIsInOwnCollection,
};
