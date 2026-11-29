import { CardKind, ActionId } from './cards.js';
import { PlayFlipEvent } from './events.js';
import { DECK, DISCARD, numberCardsInLine, lifelineIdsInLine, holdsLifeline } from './table.js';
import { PlayerStatus, LUCKY_SEVEN_COUNT, isActive } from './round.js';
import { ChoiceKind, askToChoose } from './choices.js';

// Taking a card off the deck, and what each kind of card does when it lands in front of a
// player.

// --- The deck -----------------------------------------------------------

const reshuffleDiscard = (state, events) => {
    const cardIds = state.zones.cardsIn(DISCARD);
    for (const cardId of cardIds) {
        state.zones.move(cardId, DECK, events);
    }
    state.zones.shuffle(DECK, state.rng);
    events.emit(PlayFlipEvent.DISCARD_RESHUFFLED, { count: cardIds.length });
};

// The id of the deck's top card, shuffling the discard pile back in first when the deck is
// empty. null when there is no card left to draw anywhere (every card is on the table).
const peekTopCard = (state, events) => {
    const deckIsEmpty = state.zones.count(DECK) === 0;
    if (deckIsEmpty && state.zones.count(DISCARD) > 0) {
        reshuffleDiscard(state, events);
    }
    return state.zones.topCard(DECK);
};

// --- Number cards -------------------------------------------------------

// A duplicate number busts the player, unless they hold a Lifeline: then the duplicate and the
// Lifeline are both discarded and the player stays in.
const takeDuplicate = (state, playerId, cardId, events) => {
    const lifelineIds = lifelineIdsInLine(state, playerId);
    if (lifelineIds.length === 0) {
        state.round.statuses[playerId] = PlayerStatus.BUSTED;
        events.emit(PlayFlipEvent.PLAYER_BUSTED, { playerId, cardId });
        return;
    }

    const lifelineCardId = lifelineIds[0];
    state.zones.move(cardId, DISCARD, events);
    state.zones.move(lifelineCardId, DISCARD, events);
    events.emit(PlayFlipEvent.LIFELINE_USED, { playerId, cardId, lifelineCardId });
};

// The card is already in the player's line. Duplicates never stay there, so the number cards
// in a line are always all different and their count is how many different numbers it holds.
const takeNumber = (state, playerId, cardId, events) => {
    const number = state.cards.get(cardId).definition.number;
    const sameNumberCount = numberCardsInLine(state, playerId)
        .filter(card => card.definition.number === number)
        .length;
    if (sameNumberCount > 1) {
        takeDuplicate(state, playerId, cardId, events);
        return;
    }

    if (numberCardsInLine(state, playerId).length >= LUCKY_SEVEN_COUNT) {
        state.round.luckySevenBy = playerId;
        events.emit(PlayFlipEvent.LUCKY_SEVEN, { playerId });
    }
};

// --- Lifelines ----------------------------------------------------------

// Every other active player who doesn't hold a Lifeline yet.
const lifelineRecipients = (state, giverId) => {
    return state.players.filter(playerId => {
        return playerId !== giverId
            && isActive(state, playerId)
            && !holdsLifeline(state, playerId);
    });
};

// A player may hold only one Lifeline. A second one (already in their line) is passed to
// another active player without one, the drawer choosing who; with nobody to take it, it is
// discarded.
const takeLifeline = (state, playerId, cardId, events) => {
    const holdsAnother = lifelineIdsInLine(state, playerId).length > 1;
    if (!holdsAnother) {
        return;
    }

    const options = lifelineRecipients(state, playerId);
    if (options.length === 0) {
        state.zones.move(cardId, DISCARD, events);
        events.emit(PlayFlipEvent.LIFELINE_DISCARDED, { playerId, cardId });
        return;
    }
    askToChoose(state, { kind: ChoiceKind.GIVE_LIFELINE, chooserId: playerId, cardId, options }, events);
};

// --- Taking a card ------------------------------------------------------

// What a card does once it has landed in the line of the drawTask's player. Lock In and Triple
// Draw wait in the task's heldActionIds until the draw is over; everything else acts at once.
const takeCard = (state, task, cardId, events) => {
    const card = state.cards.get(cardId);
    const { playerId } = task;

    if (card.definition.kind === CardKind.NUMBER) {
        takeNumber(state, playerId, cardId, events);
        return;
    }
    if (card.definition.kind === CardKind.MODIFIER) {
        // Modifiers only matter when the round is scored.
        return;
    }
    if (card.definition.action === ActionId.LIFELINE) {
        takeLifeline(state, playerId, cardId, events);
        return;
    }
    task.heldActionIds.push(cardId);
};

export { peekTopCard, takeCard };
