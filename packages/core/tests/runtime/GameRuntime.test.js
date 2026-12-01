import { assert } from 'chai';
import { GameRuntime, CoreErrors, CoreEvent, defineGame } from '../../src/index.js';
import { raceGame } from './raceGame.js';

const startRace = (overrides = {}) => {
    return GameRuntime.create(raceGame, { players: [1, 2], seed: 'race', ...overrides });
};

// Rolls turn about until someone wins or maxRolls is reached.
const playRolls = (runtime, maxRolls) => {
    for (let roll = 0; roll < maxRolls && runtime.outcome() === null; roll += 1) {
        const playerId = runtime.view(1).turn.playerId;
        assert.isTrue(runtime.dispatch({ type: 'roll', playerId }).ok);
    }
};

const roundTrip = (runtime) => {
    return GameRuntime.load(raceGame, JSON.parse(JSON.stringify(runtime.save())));
};

describe('GameRuntime', () => {
    describe('create', () => {
        it('starts the match with the players in turn order and the default options', () => {
            const runtime = startRace({ players: [3, 1] });

            assert.deepEqual(runtime.view(3).totals, { 1: 0, 3: 0 });
            assert.equal(runtime.view(3).turn.playerId, 3);
            assert.deepEqual(runtime.save().options, { target: 20 });
            assert.deepEqual(runtime.legalActions(3), ['roll']);
            assert.deepEqual(runtime.legalActions(1), []);
        });

        it('refuses a player count outside the game\'s range', () => {
            assert.throws(() => startRace({ players: [1] }), /2 to 4 players/);
            assert.throws(() => startRace({ players: [1, 2, 3, 4, 5] }), /2 to 4 players/);
            assert.throws(() => startRace({ players: undefined }), /list of player ids/);
        });

        it('refuses player ids that aren\'t distinct whole numbers from 1', () => {
            assert.throws(() => startRace({ players: [1, 1] }), /more than once/);
            assert.throws(() => startRace({ players: [0, 1] }), /whole numbers/);
            assert.throws(() => startRace({ players: ['a', 'b'] }), /whole numbers/);
        });

        it('refuses unknown options and options the game rejects', () => {
            assert.throws(() => startRace({ options: { speed: 2 } }), /no option "speed"/);
            assert.throws(() => startRace({ options: { target: -1 } }), /target must be/);
        });

        it('refuses a seed that isn\'t a string or a number', () => {
            assert.throws(() => startRace({ seed: true }), /seed must be a string/);
        });

        it('tells validateOptions how many will play', () => {
            const seen = [];
            const countingGame = defineGame({
                ...raceGame,
                validateOptions: (options, context) => {
                    seen.push(context);
                    return null;
                },
            });

            GameRuntime.create(countingGame, { players: [1, 2, 3], seed: 'x' });

            assert.deepEqual(seen, [{ playerCount: 3 }]);
        });

        it('takes a number seed and saves it as a number', () => {
            const runtime = startRace({ seed: 7 });

            assert.strictEqual(runtime.save().seed, 7);
            assert.deepEqual(GameRuntime.load(raceGame, runtime.save()).save(), runtime.save());
        });
    });

    describe('dispatch', () => {
        it('refuses a command that isn\'t an object, or that no action handles', () => {
            const runtime = startRace();

            assert.equal(runtime.dispatch(null).error.code, CoreErrors.BAD_COMMAND);
            assert.equal(runtime.dispatch(['roll']).error.code, CoreErrors.BAD_COMMAND);
            assert.equal(runtime.dispatch({ type: 'fly' }).error.code, CoreErrors.UNKNOWN_ACTION);
        });

        it('refuses through the action\'s guards and changes nothing', () => {
            const runtime = startRace();
            const viewBefore = runtime.view(1);

            const result = runtime.dispatch({ type: 'roll', playerId: 2 });

            assert.isFalse(result.ok);
            assert.equal(result.error.code, CoreErrors.NOT_YOUR_TURN);
            assert.deepEqual(runtime.view(1), viewBefore);
            assert.deepEqual(runtime.save().commands, []);
        });

        it('refuses a command its phase doesn\'t allow through phases.guard', () => {
            const result = startRace().dispatch({ type: 'cheat', playerId: 1 });

            assert.equal(result.error.code, CoreErrors.WRONG_PHASE);
        });

        it('applies the command, runs onEnter, then reports the final position once', () => {
            const runtime = startRace();

            const result = runtime.dispatch({ type: 'roll', playerId: 1 });

            assert.isTrue(result.ok);
            const types = result.events.map(event => event.type);
            assert.deepEqual(types, ['rolled', 'turnStarted', CoreEvent.PHASE_CHANGED]);
            assert.deepEqual(result.events[2], { type: CoreEvent.PHASE_CHANGED, playerId: 2, phase: 'roll' });
            assert.equal(runtime.view(1).turn.playerId, 2);
        });

        it('refuses every command once the game has an outcome', () => {
            const runtime = startRace({ options: { target: 1 } });
            runtime.dispatch({ type: 'roll', playerId: 1 });

            assert.deepEqual(runtime.outcome().winners, [1]);
            assert.equal(runtime.dispatch({ type: 'roll', playerId: 2 }).error.code, CoreErrors.GAME_OVER);
            assert.equal(runtime.dispatch({ type: 'fly' }).error.code, CoreErrors.GAME_OVER);
        });
    });

    describe('legal moves and check', () => {
        it('offers the definition\'s moves, and derives legalActions from them by default', () => {
            const runtime = startRace();

            assert.deepEqual(runtime.legalMoves(1), [{ command: { type: 'roll', playerId: 1 }, targets: [], label: 'Roll' }]);
            assert.deepEqual(runtime.legalMoves(2), []);
            assert.deepEqual(runtime.legalActions(1), ['roll']);
        });

        it('checks a command the way dispatch would, without running it', () => {
            const runtime = startRace();

            assert.isNull(runtime.check({ type: 'roll', playerId: 1 }));
            assert.equal(runtime.check({ type: 'roll', playerId: 2 }).code, CoreErrors.NOT_YOUR_TURN);
            assert.equal(runtime.check(null).code, CoreErrors.BAD_COMMAND);
            assert.deepEqual(runtime.save().commands, []);
            assert.equal(runtime.view(1).turn.playerId, 1);
        });
    });

    describe('save and load', () => {
        it('saves the game id, version, options, seed, players and accepted commands', () => {
            const runtime = startRace({ options: { target: 30 } });
            runtime.dispatch({ type: 'roll', playerId: 2 });
            runtime.dispatch({ type: 'roll', playerId: 1 });

            assert.deepEqual(runtime.save(), {
                gameId: 'race',
                version: 1,
                options: { target: 30 },
                seed: 'race',
                players: [1, 2],
                commands: [{ type: 'roll', playerId: 1 }],
            });
        });

        it('logs a copy of each command, and hands out a copy of the save', () => {
            const runtime = startRace();
            const command = { type: 'roll', playerId: 1 };
            runtime.dispatch(command);
            command.playerId = 2;
            runtime.save().commands.length = 0;

            assert.deepEqual(runtime.save().commands, [{ type: 'roll', playerId: 1 }]);
        });

        it('a loaded match looks and saves the same, and plays on the same', () => {
            const runtime = startRace({ options: { target: 40 } });
            playRolls(runtime, 6);

            const loaded = roundTrip(runtime);

            assert.deepEqual(loaded.view(1), runtime.view(1));
            assert.deepEqual(loaded.save(), runtime.save());
            playRolls(runtime, 4);
            playRolls(loaded, 4);
            assert.deepEqual(loaded.view(2), runtime.view(2));
        });

        it('saves the random seed of a match started without one', () => {
            const runtime = startRace({ seed: undefined });
            playRolls(runtime, 5);

            assert.isString(runtime.save().seed);
            assert.deepEqual(roundTrip(runtime).view(1), runtime.view(1));
        });

        it('refuses a save for another game or rules version', () => {
            const saved = startRace().save();

            assert.throws(() => GameRuntime.load(raceGame, { ...saved, gameId: 'chess' }), /game "chess"/);
            assert.throws(() => GameRuntime.load(raceGame, { ...saved, version: 2 }), /version 2/);
        });

        it('refuses a save whose commands no longer replay', () => {
            const saved = startRace().save();
            saved.commands.push({ type: 'roll', playerId: 2 });

            assert.throws(() => GameRuntime.load(raceGame, saved), /roll failed with NOT_YOUR_TURN/);
        });
    });

    describe('determinism', () => {
        it('the same seed and commands give the same match', () => {
            const first = startRace({ seed: 'same', options: { target: 100 } });
            const second = startRace({ seed: 'same', options: { target: 100 } });

            playRolls(first, 20);
            playRolls(second, 20);

            assert.deepEqual(second.view(1), first.view(1));
        });

        it('another seed gives other rolls', () => {
            const first = startRace({ seed: 'one', options: { target: 1000 } });
            const second = startRace({ seed: 'two', options: { target: 1000 } });

            playRolls(first, 20);
            playRolls(second, 20);

            assert.notDeepEqual(second.view(1).totals, first.view(1).totals);
        });
    });
});
