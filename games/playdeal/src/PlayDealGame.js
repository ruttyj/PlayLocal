import { defineGame, runCommand } from '@play/core';
import { DECKS } from './cards/decks.js';
import GameState from './state/GameState.js';
import { lobbyAndMatchActions } from './actions/index.js';
import { buildView } from './views/buildView.js';
import { playDeal } from './playDeal.js';

// A PlayDeal game that players join and start by command (joinGame, startGame), with test
// switches for a fixed deck order and no opening deal. The rules tests are written against it.
// A hosted match uses GameRuntime with the playDeal definition instead; both send every
// command through @play/core's runCommand with the same rules, so they play identically.

// The playDeal definition plus the lobby commands.
const lobbyPlayDeal = defineGame({ ...playDeal, actions: lobbyAndMatchActions });

// Saves are replayed (E3); this harness's saves follow the definition's rules version.
const SAVE_VERSION = playDeal.version;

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
        const result = runCommand(lobbyPlayDeal, this._state, command);
        if (result.ok) {
            // A JSON copy: a caller changing its command object afterwards can't change the
            // log, and the log already looks the way a stored save will.
            this._commandLog.push(JSON.parse(JSON.stringify(command)));
        }
        return result;
    }

    // --- Views ------------------------------------------------------------

    // What playerId may see (E2); src/views/buildView.js describes the shape. Events from
    // dispatch go through zoneLayout.redactEvents (src/state/zones.js) before they're sent to a player.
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

export default PlayDealGame;
export { SAVE_VERSION };
