import { assert } from 'chai';
import {
    Request,
    RequestStatus,
    RequestStore,
    requestGuards,
    CoreErrors,
} from '../../src/index.js';

const AUTHOR = 1;
const TARGET = 2;

const guards = requestGuards(state => state.requests);

const openRequest = (fields = {}) => {
    const requests = new RequestStore();
    const request = requests.create({ kind: 'pay', authorId: AUTHOR, targetId: TARGET, contestable: true, ...fields });
    return { requests, request };
};

const codeOf = (problem) => {
    if (problem === null) {
        return null;
    }
    return problem.code;
};

describe('Request', () => {
    it('starts open, waiting on the target, with an empty payload unless given one', () => {
        const { request } = openRequest();

        assert.equal(request.status, RequestStatus.OPEN);
        assert.equal(request.whoMustRespond(), TARGET);
        assert.deepEqual(request.payload, {});
        assert.isTrue(request.isUnresolved());
    });

    it('each contest passes the answer to the other side', () => {
        const { request } = openRequest();

        request.contest(TARGET);
        assert.equal(request.whoMustRespond(), AUTHOR);
        request.contest(AUTHOR);
        assert.equal(request.whoMustRespond(), TARGET);
        assert.deepEqual(request.contests, [TARGET, AUTHOR]);
    });

    it('accepting settles it by the number of contests', () => {
        const agreed = openRequest().request;
        agreed.accept();
        assert.equal(agreed.status, RequestStatus.AGREED);
        assert.isNull(agreed.whoMustRespond());

        const cancelled = openRequest().request;
        cancelled.contest(TARGET);
        cancelled.accept();
        assert.equal(cancelled.status, RequestStatus.CANCELLED);
        assert.isFalse(cancelled.isUnresolved());
    });

    it('an agreed request stays unresolved until it is closed', () => {
        const { request } = openRequest();
        request.accept();
        assert.isTrue(request.isUnresolved());

        request.close();
        assert.equal(request.status, RequestStatus.CLOSED);
        assert.isFalse(request.isUnresolved());
    });

    it('an expired request is resolved and waits on nobody', () => {
        const { request } = openRequest();

        request.expire();

        assert.equal(request.status, RequestStatus.EXPIRED);
        assert.isNull(request.whoMustRespond());
        assert.isFalse(request.isUnresolved());
    });
});

describe('RequestStore', () => {
    it('gives out ids from 1 and finds requests by id', () => {
        const requests = new RequestStore();
        const first = requests.create({ kind: 'a', authorId: 1, targetId: 2 });
        const second = requests.create({ kind: 'b', authorId: 1, targetId: 3 });

        assert.deepEqual([first.id, second.id], [1, 2]);
        assert.strictEqual(requests.get(2), second);
        assert.isTrue(requests.has(1));
        assert.isNull(requests.get('1'));
        assert.deepEqual(requests.all(), [first, second]);
    });

    it('lists the open requests waiting on a player', () => {
        const requests = new RequestStore();
        const toTwo = requests.create({ kind: 'a', authorId: 1, targetId: 2, contestable: true });
        const toThree = requests.create({ kind: 'a', authorId: 1, targetId: 3, contestable: true });

        toThree.contest(3);

        assert.deepEqual(requests.awaiting(2), [toTwo]);
        assert.deepEqual(requests.awaiting(1), [toThree]);
        assert.deepEqual(requests.awaiting(3), []);
    });

    it('is unresolved while any request is open or agreed', () => {
        const requests = new RequestStore();
        assert.isFalse(requests.hasUnresolved());

        const request = requests.create({ kind: 'a', authorId: 1, targetId: 2 });
        assert.isTrue(requests.hasUnresolved());

        request.accept();
        request.close();
        assert.isFalse(requests.hasUnresolved());
    });

    it('builds requests with the game\'s factory', () => {
        class CardRequest extends Request {
            constructor(fields) {
                super(fields);
                this.sourceCardId = fields.sourceCardId;
            }
        }
        const requests = new RequestStore(fields => new CardRequest(fields));

        const request = requests.create({ kind: 'a', authorId: 1, targetId: 2, sourceCardId: 9 });

        assert.instanceOf(request, CardRequest);
        assert.equal(request.sourceCardId, 9);
        assert.equal(request.id, 1);
    });
});

describe('requestGuards', () => {
    it('requestExists refuses unknown and malformed ids', () => {
        const state = { requests: openRequest().requests };

        assert.isNull(guards.requestExists(state, { requestId: 1 }));
        assert.equal(codeOf(guards.requestExists(state, { requestId: 2 })), CoreErrors.BAD_TARGET);
        assert.equal(codeOf(guards.requestExists(state, {})), CoreErrors.BAD_TARGET);
    });

    it('requestIsOpen refuses a request that has been answered', () => {
        const { requests, request } = openRequest();
        const state = { requests };
        assert.isNull(guards.requestIsOpen(state, { requestId: 1 }));

        request.accept();
        assert.equal(codeOf(guards.requestIsOpen(state, { requestId: 1 })), CoreErrors.REQUEST_NOT_OPEN);
    });

    it('isWhoMustRespond follows the contests', () => {
        const { requests, request } = openRequest();
        const state = { requests };

        assert.isNull(guards.isWhoMustRespond(state, { requestId: 1, playerId: TARGET }));
        assert.equal(codeOf(guards.isWhoMustRespond(state, { requestId: 1, playerId: AUTHOR })), CoreErrors.NOT_YOUR_RESPONSE);

        request.contest(TARGET);
        assert.isNull(guards.isWhoMustRespond(state, { requestId: 1, playerId: AUTHOR }));
    });

    it('requestIsContestable refuses a request that can\'t be contested', () => {
        const state = { requests: openRequest({ contestable: false }).requests };

        assert.equal(codeOf(guards.requestIsContestable(state, { requestId: 1 })), CoreErrors.NOT_CONTESTABLE);
    });
});

// The shape a Flip 7 style Freeze takes: the drawer must choose whom to freeze, nobody can
// contest it, and the match waits until they do.
describe('Request: a choice the author must make', () => {
    it('waits on the author, then is carried out and closed', () => {
        const requests = new RequestStore();
        const freeze = requests.create({ kind: 'freeze', authorId: 3, targetId: 3 });

        assert.deepEqual(requests.awaiting(3), [freeze]);
        assert.isNull(guards.isWhoMustRespond({ requests }, { requestId: 1, playerId: 3 }));
        assert.equal(codeOf(guards.requestIsContestable({ requests }, { requestId: 1 })), CoreErrors.NOT_CONTESTABLE);

        freeze.accept();
        freeze.close();

        assert.isFalse(requests.hasUnresolved());
    });
});
