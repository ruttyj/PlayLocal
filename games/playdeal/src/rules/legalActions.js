import { Command } from '../protocol/commands.js';
import { Stage } from '../protocol/stages.js';
import { RequestKind, RequestStatus } from '../state/Request.js';
import { Phase, currentPhase, turnPhases } from './phases.js';
import { pendingZoneId } from './requests.js';

// The command types a player may send now (the definition's legalActions). A hint for the UI
// (which buttons to enable) and later for bots: a type listed here can still be refused for
// its details, such as a card that doesn't fit.

// --- Responses --------------------------------------------------------

const holdsANoCard = (state, playerId) => {
    for (const cardId of state.zones.cardsIn(`hand:${playerId}`)) {
        if (state.cards.get(cardId).hasTag('declineRequest')) {
            return true;
        }
    }
    return false;
};

// How the player who must answer a request can answer it: a "No" when they hold one, and
// paying (the target of a payment) or giving in (everyone else).
const answersTo = (state, request, playerId) => {
    const answers = [];
    if (request.contestable && holdsANoCard(state, playerId)) {
        answers.push(Command.SAY_NO);
    }

    const mustPay = request.kind === RequestKind.PAY_VALUE && playerId === request.targetId;
    if (mustPay) {
        answers.push(Command.PAY);
    } else {
        answers.push(Command.GIVE_IN);
    }
    return answers;
};

// The author places property cards they were paid once the request is agreed.
const hasCardsToPlace = (state, request, playerId) => {
    const zoneId = pendingZoneId(request.id);
    return request.status === RequestStatus.AGREED
        && request.authorId === playerId
        && state.zones.hasZone(zoneId)
        && state.zones.count(zoneId) > 0;
};

const responseActionsFor = (state, playerId) => {
    const types = new Set();
    for (const request of state.requests.all()) {
        if (request.whoMustRespond() === playerId) {
            answersTo(state, request, playerId).forEach(type => types.add(type));
        }
        if (hasCardsToPlace(state, request, playerId)) {
            types.add(Command.PLACE_PROPERTY);
        }
    }
    return [...types];
};

// --- Turn -------------------------------------------------------------

// The commands that use up one of the turn's actions (their actions call useAction); the
// others in the action phase are free.
const ACTION_COSTING_COMMANDS = [
    Command.BANK_CARD,
    Command.PLAY_PROPERTY,
    Command.PLAY_ACTION,
    Command.ADD_BUILDING,
];

const costsAnAction = (type) => {
    return ACTION_COSTING_COMMANDS.includes(type);
};

const turnActionsFor = (state, playerId) => {
    if (state.turn.playerId !== playerId) {
        return [];
    }

    const types = turnPhases.allowedActions(state);
    const isOutOfActions = state.turn.actionsUsed >= state.settings.actionsPerTurn;
    if (currentPhase(state) === Phase.ACTION && isOutOfActions) {
        return types.filter(type => !costsAnAction(type));
    }
    return types;
};

// --- Legal actions ----------------------------------------------------

// Nothing before the game starts or after it ends.
const legalActions = (state, playerId) => {
    if (state.status.stage !== Stage.PLAYING) {
        return [];
    }
    if (currentPhase(state) === Phase.RESPONSES) {
        return responseActionsFor(state, playerId);
    }
    return turnActionsFor(state, playerId);
};

export { legalActions, answersTo };
