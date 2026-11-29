import { defineActions, requestGuards, error, CoreErrors } from '@play/core';
import { PlayFlipEvent } from './events.js';
import { PlayerStatus } from './round.js';
import { carryOutChoice } from './choices.js';
import { drawTask, pushTask } from './tasks.js';
import { phases } from './phases.js';

// The three commands a player sends:
//   { type: 'hit', playerId }                                    take a card
//   { type: 'stay', playerId }                                   bank the round score, out for the round
//   { type: 'chooseTarget', playerId, requestId, targetPlayerId } answer an open choice

const { requestExists, requestIsOpen, isWhoMustRespond } = requestGuards(state => state.requests);

// --- Guards -------------------------------------------------------------

const isTurnOwner = (state, command) => {
    if (state.round.turnPlayerId !== command.playerId) {
        return error(CoreErrors.NOT_YOUR_TURN, 'It is not your turn');
    }
    return null;
};

// List after the request guards, which prove the request exists.
const targetIsAnOption = (state, command) => {
    const { options } = state.requests.get(command.requestId).payload;
    if (!options.includes(command.targetPlayerId)) {
        return error(CoreErrors.BAD_TARGET, `Choose one of players ${options.join(', ')}`, { options: [...options] });
    }
    return null;
};

// --- Actions ------------------------------------------------------------

// The card is taken through the task stack (a draw of 1), so a Lock In or Triple Draw it turns
// out to be is resolved before the turn passes.
const hitAction = {
    type: 'hit',
    guards: [isTurnOwner, phases.guard],
    apply(state, command) {
        pushTask(state, drawTask(command.playerId, 1));
        state.round.turnTaken = true;
    },
};

const stayAction = {
    type: 'stay',
    guards: [isTurnOwner, phases.guard],
    apply(state, command, events) {
        state.round.statuses[command.playerId] = PlayerStatus.STAYED;
        state.round.turnTaken = true;
        events.emit(PlayFlipEvent.PLAYER_STAYED, { playerId: command.playerId });
    },
};

// phases.guard first: outside the choosing phase there is no choice to answer.
const chooseTargetAction = {
    type: 'chooseTarget',
    guards: [phases.guard, requestExists, requestIsOpen, isWhoMustRespond, targetIsAnOption],
    apply(state, command, events) {
        const request = state.requests.get(command.requestId);
        const choice = { kind: request.kind, chooserId: command.playerId, cardId: request.payload.cardId };

        carryOutChoice(state, choice, command.targetPlayerId, events);
        request.accept();
        request.close();
    },
};

const actions = defineActions([hitAction, stayAction, chooseTargetAction]);

export { actions };
