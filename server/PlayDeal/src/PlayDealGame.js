const { DECKS } = require('./cards/decks');
const { Errors } = require('./protocol/errors');
const { Stage } = require('./protocol/stages');
const GameState = require('./state/GameState');
const EventLog = require('./rules/EventLog');
const { error, succeed, fail } = require('./rules/result');
const { runGuards } = require('./rules/guards');
const { turnPosition, emitPhaseChangeIfAny } = require('./rules/phases');
const { startNextTurnIfDone } = require('./rules/turns');
const { actionsByType } = require('./actions');
const { buildView } = require('./views/buildView');

// Saves are replayed (E3), so a change to the rules can make an old save play out differently.
// Bump this when that happens; load refuses saves of another version.
const SAVE_VERSION = 1;

// The game's one way in (A1): every player move is a command sent to dispatch. The rules live
// in the actions (src/actions) and rules (src/rules); this class only routes commands to them.
class PlayDealGame {
    // seed        the same seed and commands always give the same game; missing = random
    // deckList    { CARD_KEY: count }; card ids follow its order
    // settings    overrides GameState's DEFAULT_SETTINGS key by key
    // dealOnStart false skips the opening deal (tests place cards themselves)
    // shuffle     false keeps the deck in list order, at the start and when it is refilled
    constructor({ seed, deckList = DECKS.standard, settings, dealOnStart = true, shuffle = true } = {}) {
        this._state = new GameState({ seed, deckList, settings, setup: { dealOnStart, shuffle } });

        // Everything save() needs to build this game again. The seed is read back from the RNG,
        // so a game started without one (a random seed) still replays exactly.
        this._setup = {
            seed: this._state.rng.getSeed(),
            deckList: { ...deckList },
            settings: { ...this._state.settings },
            dealOnStart,
            shuffle,
        };
        this._commandLog = []; // accepted commands, in order (E3)
    }

    // command: { type, playerId?, ...fields } where type is a Command.
    // Returns { ok: true, events } or { ok: false, error: { code, message } } (B1). A refused
    // command changes nothing. When a command ends the turn, the next turn starts in the same
    // dispatch, so the game is never between turns.
    dispatch(command) {
        const problem = findRefusal(this._state, command);
        if (problem) {
            return fail(problem);
        }

        const action = actionsByType.get(command.type);
        const positionBefore = turnPosition(this._state);
        const events = new EventLog();

        action.apply(this._state, command, events);
        startNextTurnIfDone(this._state, events);
        emitPhaseChangeIfAny(positionBefore, this._state, events);

        // A JSON copy: a caller changing its command object afterwards can't change the log, and
        // the log already looks the way a stored save will (fields set to undefined are dropped).
        this._commandLog.push(JSON.parse(JSON.stringify(command)));
        return succeed(events.flush());
    }

    // --- Views ------------------------------------------------------------

    // What playerId may see (E2); src/views/buildView.js describes the shape. Events from
    // dispatch go through redactEvents (src/views/redact.js) before they're sent to a player.
    getView(playerId) {
        return buildView(this._state, playerId);
    }

    // --- Save and load ----------------------------------------------------

    // The game as plain data, safe to store as JSON: how it was set up plus every accepted
    // command. Never send it to a client: replaying it reveals every hidden card.
    save() {
        return {
            version: SAVE_VERSION,
            setup: structuredClone(this._setup),
            commands: structuredClone(this._commandLog),
        };
    }

    // Builds the game again by replaying the saved commands. Throws when the save is of another
    // version, or a command no longer replays (the rules changed without a version bump).
    static load(saved) {
        if (saved.version !== SAVE_VERSION) {
            throw new Error(`Save is version ${saved.version}, this engine reads ${SAVE_VERSION}`);
        }

        const game = new PlayDealGame(saved.setup);
        for (const command of saved.commands) {
            const result = game.dispatch(command);
            if (!result.ok) {
                throw new Error(`Save doesn't replay: ${command.type} failed with ${result.error.code}`);
            }
        }
        return game;
    }

    // --- Test only --------------------------------------------------------

    // The live state, for test setup (tests/helpers/buildTestGame). Changing it skips every rule.
    getStateForTests() {
        return this._state;
    }

    // The first card (from the bottom) in the zone with this key, or null when there is none.
    findCardForTests(zoneId, key) {
        for (const cardId of this._state.zones.cardsIn(zoneId)) {
            if (this._state.cards.get(cardId).key === key) {
                return cardId;
            }
        }
        return null;
    }
}

// --- Refusals ---------------------------------------------------------

// Commands arrive from clients as JSON, so anything that isn't an object is refused rather
// than thrown on.
const isCommandShaped = (command) => {
    return typeof command === 'object' && command !== null && !Array.isArray(command);
};

// Why the command can't run, or null when it can: checks shared by every command first,
// then the action's own guards.
const findRefusal = (state, command) => {
    if (!isCommandShaped(command)) {
        return error(Errors.BAD_COMMAND, 'A command must be an object with a type');
    }
    if (state.status.stage === Stage.FINISHED) {
        return error(Errors.GAME_OVER, 'The game is over');
    }

    const action = actionsByType.get(command.type);
    if (!action) {
        return error(Errors.UNKNOWN_ACTION, `No action called "${command.type}"`);
    }
    return runGuards(action.guards, state, command);
};

module.exports = PlayDealGame;
module.exports.SAVE_VERSION = SAVE_VERSION;
