import { assert } from 'chai';
import { error, succeed, fail } from '../../src/rules/result.js';
import EventLog from '../../src/rules/EventLog.js';
import { CoreErrors } from '../../src/protocol/errors.js';

describe('result', () => {
    it('error carries a code and a message', () => {
        const problem = error(CoreErrors.NOT_YOUR_TURN, 'It is not your turn');

        assert.deepEqual(problem, { code: 'NOT_YOUR_TURN', message: 'It is not your turn' });
    });

    it('error carries details only when given', () => {
        const problem = error(CoreErrors.BAD_TARGET, 'Pick another player', { playerId: 5 });

        assert.deepEqual(problem.details, { playerId: 5 });
        assert.notProperty(error(CoreErrors.BAD_TARGET, 'Pick another player'), 'details');
    });

    it('succeed wraps the events', () => {
        const events = [{ type: 'cardMoved', cardId: 1 }];

        assert.deepEqual(succeed(events), { ok: true, events });
    });

    it('fail wraps the problem', () => {
        const problem = error(CoreErrors.WRONG_PHASE, 'Draw first');

        assert.deepEqual(fail(problem), { ok: false, error: problem });
    });
});

describe('EventLog', () => {
    it('records events in order with their data spread on', () => {
        const events = new EventLog();
        events.emit('cardMoved', { cardId: 3, from: 'hand:1', to: 'table:1' });
        events.emit('actionUsed', { used: 1, of: 3 });

        assert.deepEqual(events.flush(), [
            { type: 'cardMoved', cardId: 3, from: 'hand:1', to: 'table:1' },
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

describe('CoreErrors', () => {
    it('every error code equals its key', () => {
        for (const [key, value] of Object.entries(CoreErrors)) {
            assert.equal(value, key);
        }
    });
});
