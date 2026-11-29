import { ActionId } from './cards.js';
import { PlayFlipEvent } from './events.js';
import { lineZoneId } from './table.js';
import { isActive, activePlayers, isRoundOver } from './round.js';
import { ChoiceKind, askToChoose } from './choices.js';
import { peekTopCard, takeCard } from './drawing.js';
import { TaskKind, resolveActionTask, pushTask, topTask, popTask } from './tasks.js';

// Works through the round's task stack (tasks.js) until it is empty, a choice is waiting on a
// player, or the round is over. It is the resolving phase's onEnter, so it runs after a hit,
// after the deal starts, and after every chooseTarget answer.

const CHOICE_KIND_BY_ACTION = {
    [ActionId.LOCK_IN]: ChoiceKind.LOCK_IN,
    [ActionId.TRIPLE_DRAW]: ChoiceKind.TRIPLE_DRAW,
};

// --- Draw tasks ---------------------------------------------------------

// The draw is over. If its player is still in, the Lock In and Triple Draw cards they took are
// resolved next, in the order they were taken (pushed in reverse onto the stack). A player who
// busted resolves none of them: the cards stay in their line until the round ends.
const finishDraw = (state) => {
    const task = popTask(state);
    if (!isActive(state, task.playerId)) {
        return;
    }

    for (const cardId of [...task.heldActionIds].reverse()) {
        pushTask(state, resolveActionTask(task.playerId, cardId));
    }
};

// Takes one card for the task's player, or finishes the draw when all its cards are taken or
// the player is out (a bust stops a Triple Draw early; a Lucky Seven ends the whole round).
const stepDraw = (state, task, events) => {
    const isFinished = task.remaining === 0 || !isActive(state, task.playerId);
    if (isFinished) {
        finishDraw(state);
        return;
    }

    const cardId = peekTopCard(state, events);
    if (cardId === null) {
        state.round.deckExhausted = true;
        events.emit(PlayFlipEvent.DECK_EXHAUSTED, {});
        return;
    }

    task.remaining -= 1;
    state.zones.move(cardId, lineZoneId(task.playerId), events);
    takeCard(state, task, cardId, events);
};

// --- Resolve-action tasks -------------------------------------------------

// The player picks any active player, themselves included, for their Lock In or Triple Draw.
// A player knocked out since taking the card (by their own earlier Lock In, say) resolves
// nothing more.
const resolveHeldAction = (state, events) => {
    const task = popTask(state);
    if (!isActive(state, task.playerId)) {
        return;
    }

    const card = state.cards.get(task.cardId);
    askToChoose(state, {
        kind: CHOICE_KIND_BY_ACTION[card.definition.action],
        chooserId: task.playerId,
        cardId: task.cardId,
        options: activePlayers(state),
    }, events);
};

// --- The loop -------------------------------------------------------------

const canRunTasks = (state) => {
    return state.round.tasks.length > 0
        && !state.requests.hasUnresolved()
        && !isRoundOver(state);
};

// Every step takes a card, pops a task, opens a choice or ends the round, and only a Triple
// Draw adds new draws (three at most per card), so the loop always ends.
const runTasks = (state, events) => {
    while (canRunTasks(state)) {
        const task = topTask(state);
        if (task.kind === TaskKind.DRAW) {
            stepDraw(state, task, events);
        } else {
            resolveHeldAction(state, events);
        }
    }
};

export { runTasks };
