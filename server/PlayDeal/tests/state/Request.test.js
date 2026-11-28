const { assert } = require('chai');
const Request = require('../../src/state/Request');
const RequestStore = require('../../src/state/RequestStore');
const { RequestKind, RequestStatus } = require('../../src/state/Request');

const AUTHOR = 1;
const TARGET = 2;

const makeRequest = () => {
    return new Request({
        id: 1,
        kind: RequestKind.PAY_VALUE,
        authorId: AUTHOR,
        targetId: TARGET,
        sourceCardId: 30,
        payload: { amount: 2 },
        contestable: true,
    });
};

describe('Request', () => {
    it('starts open, waiting on the target', () => {
        const request = makeRequest();

        assert.equal(request.status, RequestStatus.OPEN);
        assert.equal(request.whoMustRespond(), TARGET);
        assert.isTrue(request.isUnresolved());
    });

    it('each "No" passes the answer to the other side', () => {
        const request = makeRequest();

        request.sayNo(TARGET);
        assert.equal(request.whoMustRespond(), AUTHOR);

        request.sayNo(AUTHOR);
        assert.equal(request.whoMustRespond(), TARGET);

        request.sayNo(TARGET);
        assert.equal(request.whoMustRespond(), AUTHOR);
        assert.deepEqual(request.noChain, [TARGET, AUTHOR, TARGET]);
    });

    it('giving in with no "No"s is agreeing', () => {
        const request = makeRequest();

        request.giveIn();

        assert.equal(request.status, RequestStatus.AGREED);
        assert.isNull(request.whoMustRespond());
        assert.isTrue(request.isUnresolved());
    });

    it('giving in to an odd number of "No"s cancels it', () => {
        const request = makeRequest();
        request.sayNo(TARGET);
        request.sayNo(AUTHOR);
        request.sayNo(TARGET);

        request.giveIn();

        assert.equal(request.status, RequestStatus.CANCELLED);
        assert.isFalse(request.isUnresolved());
    });

    it('giving in to an even number of "No"s is agreeing', () => {
        const request = makeRequest();
        request.sayNo(TARGET);
        request.sayNo(AUTHOR);

        request.giveIn();

        assert.equal(request.status, RequestStatus.AGREED);
    });

    it('a closed request is resolved', () => {
        const request = makeRequest();
        request.giveIn();

        request.close();

        assert.equal(request.status, RequestStatus.CLOSED);
        assert.isFalse(request.isUnresolved());
    });
});

describe('RequestStore', () => {
    const fields = {
        kind: RequestKind.PAY_VALUE,
        authorId: AUTHOR,
        targetId: TARGET,
        sourceCardId: 30,
        payload: { amount: 2 },
        contestable: true,
    };

    it('gives out ids from 1 and finds requests by id', () => {
        const requests = new RequestStore();

        const first = requests.create(fields);
        const second = requests.create({ ...fields, targetId: 3 });

        assert.equal(first.id, 1);
        assert.equal(second.id, 2);
        assert.strictEqual(requests.get(2), second);
        assert.isTrue(requests.has(1));
        assert.isFalse(requests.has(3));
        assert.isNull(requests.get('1'));
        assert.deepEqual(requests.all(), [first, second]);
    });

    it('is unresolved while any request is open or agreed', () => {
        const requests = new RequestStore();
        const first = requests.create(fields);
        const second = requests.create(fields);

        assert.isTrue(requests.hasUnresolved());

        first.giveIn();
        first.close();
        assert.isTrue(requests.hasUnresolved());

        second.giveIn();
        assert.isTrue(requests.hasUnresolved(), 'agreed, with cards still to place');

        second.close();
        assert.isFalse(requests.hasUnresolved());
    });
});
