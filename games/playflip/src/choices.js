import { RequestStatus } from '@play/core';
import { PlayFlipEvent } from './events.js';
import { lineZoneId } from './table.js';
import { PlayerStatus } from './round.js';
import { drawTask, pushTask } from './tasks.js';

// Choices: a card that makes its drawer pick a player. Each one is a core Request opened on
// the drawer (authorId = targetId = the drawer, not contestable); the match waits in the
// choosing phase until the drawer answers with chooseTarget. The request's payload is
// { cardId, options }: the card being resolved and the player ids the drawer may pick.
// Nothing else can happen while a choice is open, so the options can't go stale.
//
// When there is only one option the choice is carried out at once without asking.

const ChoiceKind = Object.freeze({
    LOCK_IN: 'lockIn',             // options: every active player, the drawer included
    TRIPLE_DRAW: 'tripleDraw',     // options: every active player, the drawer included
    GIVE_LIFELINE: 'giveLifeline', // options: every other active player without a Lifeline
});

// The open choice's Request, or null when nobody is choosing.
const openChoice = (state) => {
    for (const request of state.requests.all()) {
        if (request.status === RequestStatus.OPEN) {
            return request;
        }
    }
    return null;
};

// --- Carrying a choice out ----------------------------------------------

const lockIn = (state, { chooserId, cardId }, targetId, events) => {
    state.round.statuses[targetId] = PlayerStatus.LOCKED_IN;
    events.emit(PlayFlipEvent.PLAYER_LOCKED_IN, { playerId: targetId, byPlayerId: chooserId, cardId });
};

const startTripleDraw = (state, { chooserId, cardId }, targetId, events) => {
    pushTask(state, drawTask(targetId, 3));
    events.emit(PlayFlipEvent.TRIPLE_DRAW_STARTED, { playerId: targetId, byPlayerId: chooserId, cardId });
};

const giveLifeline = (state, { chooserId, cardId }, targetId, events) => {
    state.zones.move(cardId, lineZoneId(targetId), events);
    events.emit(PlayFlipEvent.LIFELINE_GIVEN, { fromPlayerId: chooserId, toPlayerId: targetId, cardId });
};

const CARRY_OUT_BY_KIND = {
    [ChoiceKind.LOCK_IN]: lockIn,
    [ChoiceKind.TRIPLE_DRAW]: startTripleDraw,
    [ChoiceKind.GIVE_LIFELINE]: giveLifeline,
};

// choice: { kind, chooserId, cardId }. targetId: the player picked.
const carryOutChoice = (state, choice, targetId, events) => {
    CARRY_OUT_BY_KIND[choice.kind](state, choice, targetId, events);
};

// --- Asking -------------------------------------------------------------

// choice: { kind, chooserId, cardId, options }. Opens a request on the chooser, or carries the
// choice out straight away when there is only one option.
const askToChoose = (state, choice, events) => {
    const { kind, chooserId, cardId, options } = choice;
    if (options.length === 1) {
        carryOutChoice(state, choice, options[0], events);
        return;
    }

    const request = state.requests.create({
        kind,
        authorId: chooserId,
        targetId: chooserId,
        payload: { cardId, options: [...options] },
        contestable: false,
    });
    events.emit(PlayFlipEvent.CHOICE_OPENED, {
        requestId: request.id,
        kind,
        chooserId,
        cardId,
        options: [...options],
    });
};

export { ChoiceKind, openChoice, carryOutChoice, askToChoose };
