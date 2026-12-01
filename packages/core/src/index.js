// The public API of @play/core: the game-agnostic building blocks a card game is made from.

// --- Runtime: the GameDefinition contract and what drives it ------------
export { defineGame } from './runtime/defineGame.js';
export { defineActions } from './runtime/defineActions.js';
export { definePhases } from './runtime/definePhases.js';
export { runCommand, checkCommand } from './runtime/runCommand.js';
export { makeMove } from './runtime/makeMove.js';
export { default as GameRuntime } from './runtime/GameRuntime.js';

// --- Rules building blocks ----------------------------------------------
export { error, succeed, fail } from './rules/result.js';
export { runGuards } from './rules/guards.js';
export { default as EventLog } from './rules/EventLog.js';
export { CoreErrors } from './protocol/errors.js';
export { CoreEvent } from './protocol/events.js';

// --- Cards and zones ----------------------------------------------------
export { default as Card, viewCard } from './cards/Card.js';
export { default as CardStore } from './cards/CardStore.js';
export { buildCards, combineDecks } from './cards/buildCards.js';
export { default as ZoneStore } from './state/ZoneStore.js';
export { defineZones, Visibility } from './state/defineZones.js';
export { default as PlayerStore } from './state/PlayerStore.js';

// --- Response windows (requests) ----------------------------------------
export { default as Request, RequestStatus } from './requests/Request.js';
export { default as RequestStore } from './requests/RequestStore.js';
export { requestGuards } from './requests/requestGuards.js';

// --- Utilities ----------------------------------------------------------
export { default as RandomNumberGen } from './utils/RandomNumberGen.js';
