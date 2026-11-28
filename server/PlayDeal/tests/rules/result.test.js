const { assert } = require('chai');
const { error, succeed, fail } = require('../../src/rules/result');
const EventLog = require('../../src/rules/EventLog');
const { Errors } = require('../../src/protocol/errors');

describe('result', () => {
    it('error carries a code and a message', () => {
        const problem = error(Errors.NOT_YOUR_TURN, 'It is not your turn');

        assert.deepEqual(problem, { code: 'NOT_YOUR_TURN', message: 'It is not your turn' });
    });

    it('error carries details only when given', () => {
        const problem = error(Errors.UNDERPAID, 'You owe 5', { owed: 5, offered: 3 });

        assert.deepEqual(problem.details, { owed: 5, offered: 3 });
        assert.notProperty(error(Errors.UNDERPAID, 'You owe 5'), 'details');
    });

    it('succeed wraps the events', () => {
        const events = [{ type: 'cardMoved', cardId: 1 }];

        assert.deepEqual(succeed(events), { ok: true, events });
    });

    it('fail wraps the problem', () => {
        const problem = error(Errors.WRONG_PHASE, 'Draw first');

        assert.deepEqual(fail(problem), { ok: false, error: problem });
    });
});

describe('EventLog', () => {
    it('records events in order with their data spread on', () => {
        const events = new EventLog();
        events.emit('cardMoved', { cardId: 3, from: 'hand:1', to: 'bank:1' });
        events.emit('actionUsed', { used: 1, of: 3 });

        assert.deepEqual(events.flush(), [
            { type: 'cardMoved', cardId: 3, from: 'hand:1', to: 'bank:1' },
            { type: 'actionUsed', used: 1, of: 3 },
        ]);
    });

    it('flush empties the log', () => {
        const events = new EventLog();
        events.emit('gameStarted', {});
        events.flush();

        assert.deepEqual(events.flush(), []);
    });
});

describe('protocol constants', () => {
    it('every error code equals its key', () => {
        for (const [key, value] of Object.entries(Errors)) {
            assert.equal(value, key);
        }
    });
});
