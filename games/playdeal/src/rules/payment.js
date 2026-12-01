import { Errors } from '../protocol/errors.js';
import { error } from '@play/core';
import { collectionOfCard, collectionZoneId, tidyCollection } from './collections.js';
import { moveToPending } from './requests.js';

// Paying a request (D3). A player pays with cards from their bank and their collections; no
// change is given. Bank cards go straight to the author's bank, and property cards wait in the
// request's pending zone until the author places them (placeProperty).

const sum = (values) => {
    let total = 0;
    for (const value of values) {
        total += value;
    }
    return total;
};

// Returns null when the payment is allowed, else an error.
// selectedValues: values of the cards offered (cards worth 0 can't be offered).
// payableTotal: the value of everything the player could pay with (bank + collections).
// Examples, owing 5 with 12 in total: [3, 2] ok; [10] ok (no change given); [3] UNDERPAID;
// [4, 3, 1] OVERPAID (the 1 isn't needed). With only 3 in total, [3] is ok: it's everything.
// With nothing at all, [] is ok.
const checkPayment = (amountOwed, selectedValues, payableTotal) => {
    const selectedTotal = sum(selectedValues);
    const paysInFull = selectedTotal >= amountOwed;
    const paysEverything = selectedTotal === payableTotal;
    if (!paysInFull && !paysEverything) {
        return error(Errors.UNDERPAID, `Owes ${amountOwed}, offered ${selectedTotal}`);
    }

    // No change is given, but every card offered must be needed: if the rest already cover the
    // amount without the smallest card, that card shouldn't be in the payment.
    // (With no cards, the smallest is Infinity and this never triggers.)
    const smallest = Math.min(...selectedValues);
    const coveredWithoutSmallest = selectedTotal - smallest >= amountOwed;
    if (paysInFull && coveredWithoutSmallest) {
        return error(Errors.OVERPAID, 'Leave out a card: the others already cover it');
    }
    return null;
};

// --- What a player can pay with ---------------------------------------

// The player's bank, or one of their collections.
const isOnPlayersTable = (state, playerId, cardId) => {
    if (state.zones.whereIs(cardId) === `bank:${playerId}`) {
        return true;
    }

    const collectionId = collectionOfCard(state, cardId);
    return collectionId !== null && state.collections.ownerOf(collectionId) === playerId;
};

// The cards on the player's table worth something: bank cards, then each collection's cards.
// Cards worth 0 (the super wild) can't pay a debt.
const payableCardIds = (state, playerId) => {
    const zoneIds = [`bank:${playerId}`];
    for (const collectionId of state.collections.idsOf(playerId)) {
        zoneIds.push(collectionZoneId(collectionId));
    }

    const cardIds = [];
    for (const zoneId of zoneIds) {
        for (const cardId of state.zones.cardsIn(zoneId)) {
            if (state.cards.get(cardId).value() > 0) {
                cardIds.push(cardId);
            }
        }
    }
    return cardIds;
};

const valuesOf = (state, cardIds) => {
    return cardIds.map(cardId => state.cards.get(cardId).value());
};

// --- Suggesting a payment ---------------------------------------------

// The card ids sorted by value, smallest first. Equal values keep their order.
const byValueAscending = (state, cardIds) => {
    return [...cardIds].sort((a, b) => state.cards.get(a).value() - state.cards.get(b).value());
};

// A payment checkPayment accepts, for the client to pre-select: bank cards before property
// (property is harder to win back), smallest first until the amount is covered, then any card
// the rest already cover is dropped, smallest first. Everything when it all falls short.
// Owing 5 with a bank of [1, 1, 1, 10]: takes 1, 1, 1, 10, then drops the 1s -> [10].
const suggestPayment = (state, playerId, amount) => {
    const payable = payableCardIds(state, playerId);
    const bankIds = payable.filter(cardId => state.zones.whereIs(cardId) === `bank:${playerId}`);
    const propertyIds = payable.filter(cardId => !bankIds.includes(cardId));
    const inOrder = [...byValueAscending(state, bankIds), ...byValueAscending(state, propertyIds)];

    const chosen = [];
    let total = 0;
    for (const cardId of inOrder) {
        if (total >= amount) {
            break;
        }
        chosen.push(cardId);
        total += state.cards.get(cardId).value();
    }

    return dropSpareCards(state, chosen, amount);
};

// Drops the smallest card while the others still cover the amount, so no card is spare.
const dropSpareCards = (state, cardIds, amount) => {
    const kept = byValueAscending(state, cardIds);
    let total = sum(valuesOf(state, kept));
    while (kept.length > 0 && total - state.cards.get(kept[0]).value() >= amount) {
        total -= state.cards.get(kept[0]).value();
        kept.shift();
    }
    return kept;
};

// --- Guards -----------------------------------------------------------

// For pay: { cardIds }, a list that may be empty (a player with nothing pays nothing).
// Duplicates are refused because the same card would count twice.
const hasPaymentList = (state, command) => {
    const cardIds = command.cardIds;
    if (!Array.isArray(cardIds)) {
        return error(Errors.BAD_COMMAND, 'cardIds must be a list of card ids (empty to pay nothing)');
    }

    const hasDuplicates = new Set(cardIds).size !== cardIds.length;
    if (hasDuplicates) {
        return error(Errors.BAD_COMMAND, 'cardIds lists the same card more than once');
    }
    return null;
};

// List after hasPaymentList.
const cardsArePayable = (state, command) => {
    for (const cardId of command.cardIds) {
        if (!isOnPlayersTable(state, command.playerId, cardId)) {
            return error(Errors.CARD_NOT_THERE, `Card ${cardId} is not in your bank or collections`);
        }
        if (state.cards.get(cardId).value() === 0) {
            return error(Errors.CARD_CANT_DO_THAT, `Card ${cardId} has no value to pay with`);
        }
    }
    return null;
};

// For pay on a payValue request. List after cardsArePayable.
const paymentCoversDebt = (state, command) => {
    const request = state.requests.get(command.requestId);
    const payableTotal = sum(valuesOf(state, payableCardIds(state, command.playerId)));
    return checkPayment(request.payload.amount, valuesOf(state, command.cardIds), payableTotal);
};

// --- Handing cards over -----------------------------------------------

// Moves the paid cards towards the request's author: property cards to the pending zone for
// the author to place, everything else (houses and hotels too) to their bank. The collections
// paid from are tidied: paying with property can break a set, and its buildings then go to the
// payer's bank (D3), and a collection the payment emptied is removed.
const transferPayment = (state, request, cardIds, events) => {
    for (const cardId of cardIds) {
        const fromCollectionId = collectionOfCard(state, cardId);

        if (state.cards.get(cardId).hasTag('property')) {
            moveToPending(state, request.id, cardId, events);
        } else {
            state.zones.move(cardId, `bank:${request.authorId}`, events);
        }

        tidyCollection(state, fromCollectionId, events);
    }
};

export {
    checkPayment,
    payableCardIds,
    suggestPayment,
    hasPaymentList,
    cardsArePayable,
    paymentCoversDebt,
    transferPayment,
};
