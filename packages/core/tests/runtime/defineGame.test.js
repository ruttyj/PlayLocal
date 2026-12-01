import { assert } from 'chai';
import { defineGame, defineActions, definePhases } from '../../src/index.js';

const noop = () => {
    return null;
};

const rollAction = { type: 'roll', guards: [], apply: noop };

// A minimal valid definition; each test breaks one thing.
const validDefinition = (overrides = {}) => {
    return {
        id: 'tiny',
        name: 'Tiny',
        version: 1,
        minPlayers: 1,
        maxPlayers: 2,
        defaultOptions: {},
        setup: () => ({}),
        actions: defineActions([rollAction]),
        phases: definePhases({ phaseOf: () => null, phases: [{ name: 'roll', allowedActions: ['roll'] }] }),
        view: () => ({}),
        legalMoves: () => [],
        outcome: () => null,
        ...overrides,
    };
};

describe('defineActions', () => {
    it('finds actions by type, in the order listed', () => {
        const passAction = { type: 'pass', guards: [], apply: noop };
        const actions = defineActions([rollAction, passAction]);

        assert.equal(actions.get('pass'), passAction);
        assert.isNull(actions.get('fly'));
        assert.isNull(actions.get(undefined));
        assert.isTrue(actions.has('roll'));
        assert.deepEqual(actions.types(), ['roll', 'pass']);
    });

    it('refuses two actions for one type', () => {
        assert.throws(() => defineActions([rollAction, { ...rollAction }]), /Two actions handle "roll"/);
    });

    it('refuses malformed actions', () => {
        assert.throws(() => defineActions('roll'), /list of actions/);
        assert.throws(() => defineActions([null]), /must be an object/);
        assert.throws(() => defineActions([{ guards: [], apply: noop }]), /needs a type/);
        assert.throws(() => defineActions([{ type: 'roll', apply: noop }]), /guards list/);
        assert.throws(() => defineActions([{ type: 'roll', guards: ['x'], apply: noop }]), /guard that isn't a function/);
        assert.throws(() => defineActions([{ type: 'roll', guards: [] }]), /apply function/);
    });
});

describe('defineGame', () => {
    it('returns the definition frozen, with the optional functions filled in', () => {
        const game = defineGame(validDefinition());

        assert.isFrozen(game);
        assert.isNull(game.validateOptions({}));
        const events = [{ type: 'rolled' }];
        assert.equal(game.redactEvents(events, 1), events);
        assert.deepEqual(game.legalActions({}, 1), []);
    });

    it('derives legalActions from legalMoves when not given: each type once, in order', () => {
        const moves = [
            { command: { type: 'play', playerId: 1, cardId: 4 }, targets: [] },
            { command: { type: 'end', playerId: 1 }, targets: [] },
            { command: { type: 'play', playerId: 1, cardId: 5 }, targets: [] },
        ];
        const game = defineGame(validDefinition({ legalMoves: () => moves }));

        assert.deepEqual(game.legalActions({}, 1), ['play', 'end']);
    });

    it('keeps a legalActions the game gives', () => {
        const game = defineGame(validDefinition({ legalActions: () => ['roll'] }));

        assert.deepEqual(game.legalActions({}, 1), ['roll']);
    });

    it('refuses unknown fields, so a misspelt one fails loudly', () => {
        assert.throws(() => defineGame(validDefinition({ legalAction: noop })), /unknown field "legalAction"/);
    });

    it('refuses a missing id, name or version', () => {
        assert.throws(() => defineGame(validDefinition({ id: '' })), /needs an id/);
        assert.throws(() => defineGame(validDefinition({ name: undefined })), /needs a name/);
        assert.throws(() => defineGame(validDefinition({ version: null })), /needs a version/);
    });

    it('refuses player counts that make no sense', () => {
        assert.throws(() => defineGame(validDefinition({ minPlayers: 0 })), /minPlayers/);
        assert.throws(() => defineGame(validDefinition({ minPlayers: 3, maxPlayers: 2 })), /maxPlayers/);
        assert.throws(() => defineGame(validDefinition({ maxPlayers: 2.5 })), /whole/);
    });

    it('refuses missing or malformed functions and options', () => {
        assert.throws(() => defineGame(validDefinition({ outcome: undefined })), /needs a outcome function/);
        assert.throws(() => defineGame(validDefinition({ legalMoves: undefined })), /needs a legalMoves function/);
        assert.throws(() => defineGame(validDefinition({ legalActions: [] })), /legalActions must be a function/);
        assert.throws(() => defineGame(validDefinition({ redactEvents: 'all' })), /redactEvents must be a function/);
        assert.throws(() => defineGame(validDefinition({ defaultOptions: [] })), /defaultOptions object/);
    });

    it('refuses actions and phases not built by defineActions and definePhases', () => {
        assert.throws(() => defineGame(validDefinition({ actions: [rollAction] })), /defineActions/);
        assert.throws(() => defineGame(validDefinition({ phases: {} })), /definePhases/);
    });

    it('refuses a phase that allows a command no action handles', () => {
        const phases = definePhases({ phaseOf: () => null, phases: [{ name: 'p', allowedActions: ['roll', 'fly'] }] });

        assert.throws(() => defineGame(validDefinition({ phases })), /allows "fly"/);
    });
});
