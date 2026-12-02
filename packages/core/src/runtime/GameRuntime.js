import EventLog from '../rules/EventLog.js';
import RandomNumberGen from '../utils/RandomNumberGen.js';
import { runCommand, checkCommand } from './runCommand.js';

// One match of one game (A1, E3): the only way into a game's state. Every player move is a
// command sent to dispatch. The runtime knows nothing about the game's rules; it drives the
// GameDefinition it was created with.
//
// Matches are event-sourced: a save is how the match was set up plus every accepted command,
// and loading replays them. That only works because games are deterministic: all randomness
// comes from the seeded RNG the runtime hands to setup.

// --- Checking how a match is set up -------------------------------------

const checkPlayers = (definition, players) => {
    if (!Array.isArray(players)) {
        throw new Error('players must be a list of player ids');
    }

    const { minPlayers, maxPlayers } = definition;
    if (players.length < minPlayers || players.length > maxPlayers) {
        throw new Error(`${definition.name} takes ${minPlayers} to ${maxPlayers} players, not ${players.length}`);
    }
    for (const playerId of players) {
        if (!Number.isInteger(playerId) || playerId < 1) {
            throw new Error(`Player ids are whole numbers from 1, not ${JSON.stringify(playerId)}`);
        }
    }
    if (new Set(players).size !== players.length) {
        throw new Error('players lists the same player more than once');
    }
};

// The seed must be a string or a finite number: the RNG is keyed by its text.
const checkSeed = (seed) => {
    if (seed === undefined) {
        return;
    }

    const isText = typeof seed === 'string';
    const isNumber = typeof seed === 'number' && Number.isFinite(seed);
    if (!isText && !isNumber) {
        throw new Error('seed must be a string or a finite number when given');
    }
};

// The default options with the given ones on top. Every option must be one the game declares
// in defaultOptions; the game then checks the values, knowing how many will play.
const resolveOptions = (definition, options, playerCount) => {
    for (const key of Object.keys(options)) {
        if (!Object.hasOwn(definition.defaultOptions, key)) {
            throw new Error(`${definition.name} has no option "${key}"`);
        }
    }

    const resolved = { ...structuredClone(definition.defaultOptions), ...structuredClone(options) };
    const problem = definition.validateOptions(resolved, { playerCount });
    if (problem) {
        throw new Error(`Bad options for ${definition.name}: ${problem}`);
    }
    return resolved;
};

// --- Runtime ----------------------------------------------------------

class GameRuntime {
    // Use GameRuntime.create or GameRuntime.load.
    constructor(definition, state, match) {
        this._definition = definition;
        this._state = state;
        this._match = match; // { players, options, seed }: everything create needs to rebuild it
        this._commandLog = []; // accepted commands, in order, as JSON copies
    }

    // Starts a match. players: the player ids in turn order. options: overrides the game's
    // defaultOptions key by key. seed: the same seed and commands always give the same match;
    // missing = a random seed (still saved, so the match replays).
    // Throws when the players, options or seed are wrong for this game: the host checks
    // those before starting, so reaching here with bad ones is a programming error.
    static create(definition, { players, options = {}, seed } = {}) {
        checkPlayers(definition, players);
        checkSeed(seed);
        const resolvedOptions = resolveOptions(definition, options, players.length);

        const rng = new RandomNumberGen(seed);
        const state = definition.setup({
            players: [...players],
            options: structuredClone(resolvedOptions),
            rng,
        });

        // Setting up isn't a command, so whatever the phases do on the way in isn't reported:
        // clients read the starting view instead.
        definition.phases.settle(state, null, new EventLog());

        const match = { players: [...players], options: resolvedOptions, seed: rng.getSeed() };
        return new GameRuntime(definition, state, match);
    }

    // Rebuilds a match by replaying a save. Throws when the save is for another game or rules
    // version, or a command no longer replays (the rules changed without a version bump).
    static load(definition, saved) {
        if (saved.gameId !== definition.id) {
            throw new Error(`Save is for game "${saved.gameId}", not "${definition.id}"`);
        }
        if (saved.version !== definition.version) {
            throw new Error(`Save is version ${saved.version}, ${definition.name} is version ${definition.version}`);
        }

        const runtime = GameRuntime.create(definition, {
            players: saved.players,
            options: saved.options,
            seed: saved.seed,
        });
        for (const command of saved.commands) {
            const result = runtime.dispatch(command);
            if (!result.ok) {
                throw new Error(`Save doesn't replay: ${command.type} failed with ${result.error.code}`);
            }
        }
        return runtime;
    }

    // command: { type, playerId?, ...fields }. Returns { ok: true, events } or
    // { ok: false, error: { code, message } }. A refused command changes nothing and isn't
    // logged. The events are unredacted: pass them through definition.redactEvents before
    // sending them to a player.
    dispatch(command) {
        const result = runCommand(this._definition, this._state, command);
        if (result.ok) {
            // A JSON copy: a caller changing its command object afterwards can't change the
            // log, and the log already looks the way a stored save will.
            this._commandLog.push(JSON.parse(JSON.stringify(command)));
        }
        return result;
    }

    // Whether dispatch would accept the command now, without running it: null when it would,
    // else the error it would refuse with.
    check(command) {
        return checkCommand(this._definition, this._state, command);
    }

    // What playerId may see, as plain data safe to send.
    view(playerId) {
        return this._definition.view(this._state, playerId);
    }

    // Every move playerId may make now (Move in defineGame.js), as plain data safe to send.
    legalMoves(playerId) {
        return this._definition.legalMoves(this._state, playerId);
    }

    // The command types playerId may send now.
    legalActions(playerId) {
        return this._definition.legalActions(this._state, playerId);
    }

    // null while the match is on, then { winners, scores? }.
    outcome() {
        return this._definition.outcome(this._state);
    }

    // The match as plain JSON data: { gameId, version, options, seed, players, commands }.
    // Never send it to a client: replaying it reveals every hidden card.
    save() {
        return {
            gameId: this._definition.id,
            version: this._definition.version,
            options: structuredClone(this._match.options),
            seed: this._match.seed,
            players: [...this._match.players],
            commands: structuredClone(this._commandLog),
        };
    }

    // The live state, for test setup. Changing it skips every rule.
    getStateForTests() {
        return this._state;
    }
}

export default GameRuntime;
