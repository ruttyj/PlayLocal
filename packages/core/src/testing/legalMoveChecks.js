import GameRuntime from '../runtime/GameRuntime.js';
import RandomNumberGen from '../utils/RandomNumberGen.js';

// Test helpers that hold a game to the legalMoves promise: every move it offers is one dispatch
// accepts as it stands. A game's test suite drives seeded matches with playRandomMoves, which
// checks every player's moves before each command and, now and then, really dispatches each
// one on a replayed copy of the match. Imported from '@play/core/testing'.

// --- Shape ------------------------------------------------------------

// Whether the value comes back the same from JSON: no undefined, NaN, class instances or the
// like anywhere inside.
const isPlainJson = (value) => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') {
        return true;
    }
    if (typeof value === 'number') {
        return Number.isFinite(value);
    }
    if (Array.isArray(value)) {
        return value.every(isPlainJson);
    }

    const isPlainObject = typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
    if (!isPlainObject) {
        return false;
    }
    return Object.values(value).every(isPlainJson);
};

// What is wrong with the move's shape for this player, or null. A move is sent to clients, so
// it must be plain JSON, and its command must be the player's own.
const whyMoveIsMalformed = (move, playerId) => {
    const isObject = typeof move === 'object' && move !== null;
    if (!isObject || typeof move.command !== 'object' || move.command === null) {
        return 'a move needs a command object';
    }
    if (move.command.playerId !== playerId) {
        return `the command is for player ${move.command.playerId}, not ${playerId}`;
    }
    if (!Array.isArray(move.targets)) {
        return 'targets must be a list (empty when nothing is tapped after the source)';
    }
    if (!isPlainJson(move)) {
        return 'a move must be plain JSON';
    }
    return null;
};

// --- Checking every move now ------------------------------------------

// Every move any of the players is offered now that is malformed or that dispatch would refuse
// (checked with runtime.check, which runs the guards without changing anything).
// Returns [{ playerId, move, problem }]; [] when every move holds.
const findBadMoves = (runtime, playerIds) => {
    const bad = [];
    for (const playerId of playerIds) {
        for (const move of runtime.legalMoves(playerId)) {
            const problem = whyMoveIsMalformed(move, playerId) || runtime.check(move.command);
            if (problem !== null) {
                bad.push({ playerId, move, problem });
            }
        }
    }
    return bad;
};

// Really dispatches each player's moves, each on its own copy of the match (replayed from the
// save), so an apply that throws or a guard that reads something it shouldn't is caught too.
// Returns [{ playerId, move, problem }] for the moves refused or thrown on.
const findMovesThatFailToDispatch = (definition, runtime, playerIds) => {
    const save = runtime.save();
    const bad = [];
    for (const playerId of playerIds) {
        for (const move of runtime.legalMoves(playerId)) {
            const problem = dispatchOnCopy(definition, save, move.command);
            if (problem !== null) {
                bad.push({ playerId, move, problem });
            }
        }
    }
    return bad;
};

const dispatchOnCopy = (definition, save, command) => {
    try {
        const result = GameRuntime.load(definition, save).dispatch(command);
        if (!result.ok) {
            return result.error;
        }
        return null;
    } catch (thrown) {
        return { thrown: thrown.message };
    }
};

const describeBadMoves = (bad) => {
    return bad.map((entry) => {
        return `player ${entry.playerId}: ${JSON.stringify(entry.move.command)} -> ${JSON.stringify(entry.problem)}`;
    }).join('\n');
};

const failIfAnyBad = (bad, when) => {
    if (bad.length > 0) {
        throw new Error(`${when}, legalMoves offered moves that fail:\n${describeBadMoves(bad)}`);
    }
};

// --- Random play ------------------------------------------------------

const pickOne = (rng, items) => {
    return items[rng.randIntBetween(0, items.length - 1)];
};

// The command types among the moves, each once. A bot picks a type first, then a move of that
// type, so a type with many moves (every card and every place it fits) doesn't crowd out the
// one move that ends a turn.
const commandTypes = (moves) => {
    const types = [];
    for (const move of moves) {
        if (!types.includes(move.command.type)) {
            types.push(move.command.type);
        }
    }
    return types;
};

// Every player who has a move now, with their moves: [{ playerId, moves }].
const playersWithMoves = (runtime, playerIds) => {
    const movers = [];
    for (const playerId of playerIds) {
        const moves = runtime.legalMoves(playerId);
        if (moves.length > 0) {
            movers.push({ playerId, moves });
        }
    }
    return movers;
};

const chooseMove = (rng, movers) => {
    const { moves } = pickOne(rng, movers);
    const type = pickOne(rng, commandTypes(moves));
    return pickOne(rng, moves.filter(move => move.command.type === type));
};

// Plays a seeded match by choosing among the legal moves at random, and checks the promise all
// the way: before each command every player's moves are checked (findBadMoves), and every
// replayEvery commands each one is dispatched on a copy as well. Throws when a move fails, when
// nobody has a move while the match is still on (it would be stuck), or when the chosen move
// is refused.
//   match       { players, options?, seed } for GameRuntime.create
//   maxCommands stop after this many commands even if the match isn't over
//   replayEvery dispatch every move on copies every this many commands (0 = never)
// Returns { runtime, commands, isOver, typeCounts }, where typeCounts is { commandType: count }
// of what was dispatched, so a test can check the match reached the moves it cares about.
const playRandomMoves = (definition, match, { maxCommands = 300, replayEvery = 0 } = {}) => {
    const runtime = GameRuntime.create(definition, match);
    const rng = new RandomNumberGen(`${match.seed}:moves`);
    const playerIds = match.players;
    const typeCounts = {};

    let commands = 0;
    while (commands < maxCommands && runtime.outcome() === null) {
        failIfAnyBad(findBadMoves(runtime, playerIds), `After ${commands} commands`);
        if (replayEvery > 0 && commands % replayEvery === 0) {
            failIfAnyBad(findMovesThatFailToDispatch(definition, runtime, playerIds), `On copies after ${commands} commands`);
        }

        const movers = playersWithMoves(runtime, playerIds);
        if (movers.length === 0) {
            throw new Error(`After ${commands} commands nobody has a move, but the match isn't over`);
        }

        const move = chooseMove(rng, movers);
        const result = runtime.dispatch(move.command);
        if (!result.ok) {
            throw new Error(`The chosen move ${JSON.stringify(move.command)} was refused: ${result.error.message}`);
        }
        commands += 1;
        typeCounts[move.command.type] = (typeCounts[move.command.type] || 0) + 1;
    }

    return { runtime, commands, isOver: runtime.outcome() !== null, typeCounts };
};

export { findBadMoves, findMovesThatFailToDispatch, playRandomMoves };
