import { ActionRegistry } from './defineActions.js';
import { PhaseMachine } from './definePhases.js';

// The GameDefinition contract: everything a host (GameRuntime, the server) knows about a game.
// docs/plans/platform/core-contract.md explains each field and how to add a game.
//
// A player id is a positive integer seat number; the host picks them (usually 1..n) and the
// game uses them as its own player ids. Turn order is the order of the players list.
//
// @typedef {number} PlayerId
//
// @typedef {Object} Command      what a client sends: { type, playerId?, ...fields }, plain JSON
// @typedef {Object} GameEvent    { type, ...fields }, emitted through an EventLog
//
// @typedef {Object} Outcome
// @property {PlayerId[]} winners                    may be empty (nobody won)
// @property {Object<string, number>} [scores]       final scores by player id, when the game scores
//
// @typedef {Object} GameDefinition
// @property {string} id                  stable key, e.g. 'race'; saves carry it
// @property {string} name                shown to players
// @property {number|string} version      the rules version; a save only loads on the same version
// @property {number} minPlayers
// @property {number} maxPlayers
// @property {Object} defaultOptions      every option the game takes, with its default value
// @property {function(Object, {playerCount?: number}): (string|null)} validateOptions
//           a problem with the merged options, or null. playerCount is missing when the host
//           checks options before the players are known (in a lobby), so check it only when given.
// @property {function({players: PlayerId[], options: Object, rng: RandomNumberGen}): Object} setup
//           builds the starting state; all randomness must come from rng (keep it in the state)
// @property {ActionRegistry} actions     from defineActions
// @property {PhaseMachine} phases        from definePhases
// @property {function(Object, PlayerId): Object} view           what one player may see, as plain data
// @property {function(Object, PlayerId): Move[]} legalMoves     every move the player may make now
// @property {function(Object, PlayerId): string[]} legalActions command types the player may send
//           now; defaults to the types of legalMoves, in order, each once
// @property {function(Object): (Outcome|null)} outcome          null until the game is over
// @property {function(GameEvent[], PlayerId): GameEvent[]} redactEvents
//           the events of one dispatch as one player may see them; defaults to all of them
//
// A Move is one thing a player may do now: a command dispatch accepts as it stands, plus the
// hints a client needs for "select a card, then tap where it goes" (UI decision G1).
// docs/plans/platform/core-contract.md, "Legal moves", explains each field.
//
// @typedef {Object} Move
// @property {Command} command        complete, with playerId: dispatch accepts it as it stands
// @property {string} [label]         a short verb for a button or chip, e.g. 'Bank'
// @property {MoveSpot} [source]      what the player selects first, usually a card
// @property {MoveSpot[]} targets     what they tap after it, in order; [] when nothing
// @property {number} [requestId]     the open request (response window) the move answers
// @property {Pick[]} [picks]         fields of command the player may fill in differently
//
// @typedef {Object} MoveSpot  a place on the table, with whichever of these apply: zoneId,
//                             cardId, playerId, area (a client-drawn place that is no zone,
//                             such as 'play' or 'newCollection')
//
// @typedef {Object} Pick      { field, kind: 'cards', options: cardId[], min, max, ...rules }:
//                             command[field] may be any min..max of options that meets the rules

const REQUIRED_FUNCTIONS = ['setup', 'view', 'legalMoves', 'outcome'];
const OPTIONAL_FUNCTIONS = ['validateOptions', 'legalActions', 'redactEvents'];
const KNOWN_FIELDS = [
    'id', 'name', 'version', 'minPlayers', 'maxPlayers', 'defaultOptions', 'actions', 'phases',
    ...REQUIRED_FUNCTIONS,
    ...OPTIONAL_FUNCTIONS,
];

// --- Defaults for the optional fields -----------------------------------

const acceptAnyOptions = () => {
    return null;
};

const showEveryEvent = (events) => {
    return events;
};

// The default legalActions, for a game whose legalMoves says it all: the command types of the
// moves, in the order they first appear.
const typesOfLegalMoves = (legalMoves) => {
    return (state, playerId) => {
        const types = [];
        for (const move of legalMoves(state, playerId)) {
            if (!types.includes(move.command.type)) {
                types.push(move.command.type);
            }
        }
        return types;
    };
};

// --- Checks -----------------------------------------------------------

// Unknown fields are refused so a misspelt one (legalAction) fails loudly instead of being
// silently ignored.
const checkFieldNames = (definition) => {
    for (const field of Object.keys(definition)) {
        if (!KNOWN_FIELDS.includes(field)) {
            throw new Error(`Game definition has an unknown field "${field}"`);
        }
    }
};

const checkIdentity = (definition) => {
    if (typeof definition.id !== 'string' || definition.id === '') {
        throw new Error('A game needs an id');
    }
    if (typeof definition.name !== 'string' || definition.name === '') {
        throw new Error(`Game "${definition.id}" needs a name`);
    }

    const versionType = typeof definition.version;
    if (versionType !== 'number' && versionType !== 'string') {
        throw new Error(`Game "${definition.id}" needs a version (number or string)`);
    }
};

const checkPlayerCounts = ({ id, minPlayers, maxPlayers }) => {
    const areWholeNumbers = Number.isInteger(minPlayers) && Number.isInteger(maxPlayers);
    if (!areWholeNumbers || minPlayers < 1 || maxPlayers < minPlayers) {
        throw new Error(`Game "${id}" needs whole minPlayers >= 1 and maxPlayers >= minPlayers`);
    }
};

const checkFunctions = (definition) => {
    for (const field of REQUIRED_FUNCTIONS) {
        if (typeof definition[field] !== 'function') {
            throw new Error(`Game "${definition.id}" needs a ${field} function`);
        }
    }
    for (const field of OPTIONAL_FUNCTIONS) {
        const value = definition[field];
        if (value !== undefined && typeof value !== 'function') {
            throw new Error(`Game "${definition.id}": ${field} must be a function when given`);
        }
    }
};

const checkDefaultOptions = ({ id, defaultOptions }) => {
    const isPlainObject = typeof defaultOptions === 'object'
        && defaultOptions !== null
        && !Array.isArray(defaultOptions);
    if (!isPlainObject) {
        throw new Error(`Game "${id}" needs a defaultOptions object (it may be empty)`);
    }
};

// Every type a phase allows must be an action, so a renamed command can't leave a phase
// pointing at nothing.
const checkActionsAndPhases = ({ id, actions, phases }) => {
    if (!(actions instanceof ActionRegistry)) {
        throw new Error(`Game "${id}": actions must come from defineActions`);
    }
    if (!(phases instanceof PhaseMachine)) {
        throw new Error(`Game "${id}": phases must come from definePhases`);
    }

    for (const type of phases.mentionedActionTypes()) {
        if (!actions.has(type)) {
            throw new Error(`Game "${id}": a phase allows "${type}", but no action handles it`);
        }
    }
};

// --- Define -----------------------------------------------------------

// Checks a game definition and returns it frozen, with the optional fields filled in.
// Throws on anything malformed: a broken game should fail when its module loads, not mid-match.
const defineGame = (definition) => {
    if (typeof definition !== 'object' || definition === null) {
        throw new Error('defineGame needs a definition object');
    }

    checkFieldNames(definition);
    checkIdentity(definition);
    checkPlayerCounts(definition);
    checkFunctions(definition);
    checkDefaultOptions(definition);
    checkActionsAndPhases(definition);

    return Object.freeze({
        ...definition,
        defaultOptions: Object.freeze(structuredClone(definition.defaultOptions)),
        validateOptions: definition.validateOptions || acceptAnyOptions,
        legalActions: definition.legalActions || typesOfLegalMoves(definition.legalMoves),
        redactEvents: definition.redactEvents || showEveryEvent,
    });
};

export { defineGame };
