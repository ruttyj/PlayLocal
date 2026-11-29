import { defineActions } from '@play/core';
import joinGameAction from './joinGame.js';
import startGameAction from './startGame.js';
import drawCardsAction from './drawCards.js';
import bankCardAction from './bankCard.js';
import playPropertyAction from './playProperty.js';
import movePropertyAction from './moveProperty.js';
import flipWildAction from './flipWild.js';
import playActionAction from './playAction.js';
import addBuildingAction from './addBuilding.js';
import sayNoAction from './sayNo.js';
import giveInAction from './giveIn.js';
import payAction from './pay.js';
import placePropertyAction from './placeProperty.js';
import discardAction from './discard.js';
import endTurnAction from './endTurn.js';

// Every command a player can send (A1). An action is { type, guards, apply }:
//   type    the Command it handles
//   guards  checks run in order before anything changes (rules/guards.js, B2)
//   apply   (state, command, events) changes the state and emits events (E1)

// The commands of a match in play: the playDeal definition's actions.
const MATCH_ACTIONS = [
    drawCardsAction,
    bankCardAction,
    playPropertyAction,
    movePropertyAction,
    flipWildAction,
    playActionAction,
    addBuildingAction,
    sayNoAction,
    giveInAction,
    payAction,
    placePropertyAction,
    discardAction,
    endTurnAction,
];

// Joining and starting by command. A hosted match is set up with its players instead, so only
// PlayDealGame's lobby-driven test harness adds these.
const LOBBY_ACTIONS = [
    joinGameAction,
    startGameAction,
];

const matchActions = defineActions(MATCH_ACTIONS);
const lobbyAndMatchActions = defineActions([...LOBBY_ACTIONS, ...MATCH_ACTIONS]);

export { matchActions, lobbyAndMatchActions };
