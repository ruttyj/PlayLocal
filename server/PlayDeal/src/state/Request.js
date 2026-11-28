// What a request asks for. Each kind keeps its own data in the request's payload:
//   payValue         { amount, collectionId? }  pay at least amount (collectionId: what rent was charged for)
//   stealProperty    { targetCardId }  the target's property card goes to the author
//   swapProperty     { targetCardId, offeredCardId }  the two property cards change owners
//   stealCollection  { targetCollectionId }  the target's complete set, buildings too, goes to the author
const RequestKind = {
    PAY_VALUE: 'payValue',
    STEAL_PROPERTY: 'stealProperty',
    SWAP_PROPERTY: 'swapProperty',
    STEAL_COLLECTION: 'stealCollection',
};

const RequestStatus = {
    OPEN: 'open',           // waiting on whoever whoMustRespond() names
    CANCELLED: 'cancelled', // the author gave in to a "No"
    AGREED: 'agreed',       // the target gave in; payment or effect follows
    CLOSED: 'closed',       // everything has changed hands
};

// One player asking another for something (D2). A card aimed at several players opens one
// request per target, all sharing sourceCardId, so each target answers on their own.
// The "No" chain replaces the old stack of counter-requests: whose turn it is to answer, and
// what giving in means, both follow from how many "No"s have been said.
class Request {
    // kind: a RequestKind. payload: what the kind needs, e.g. { amount: 2 }.
    // contestable: whether "No" cards can be played on it.
    constructor({ id, kind, authorId, targetId, sourceCardId, payload, contestable }) {
        this.id = id;
        this.kind = kind;
        this.authorId = authorId;
        this.targetId = targetId;
        this.sourceCardId = sourceCardId;
        this.payload = payload;
        this.contestable = contestable;
        this.noChain = []; // ids of the players who said "No", in order
        this.status = RequestStatus.OPEN;
    }

    // The target answers first. Each "No" passes the answer to the other side.
    // null once the request is no longer open.
    whoMustRespond() {
        if (this.status !== RequestStatus.OPEN) {
            return null;
        }

        const noCountIsEven = this.noChain.length % 2 === 0;
        if (noCountIsEven) {
            return this.targetId;
        }
        return this.authorId;
    }

    sayNo(playerId) {
        this.noChain.push(playerId);
    }

    // Whoever must respond accepts where things stand. An odd number of "No"s means the
    // target's last "No" stands; an even number means the target gives in.
    giveIn() {
        const noCountIsOdd = this.noChain.length % 2 === 1;
        if (noCountIsOdd) {
            this.status = RequestStatus.CANCELLED;
        } else {
            this.status = RequestStatus.AGREED;
        }
    }

    // Open, or agreed with something still to hand over. Either way the author's turn waits
    // in the responses phase.
    isUnresolved() {
        return this.status === RequestStatus.OPEN || this.status === RequestStatus.AGREED;
    }

    // Called once everything has changed hands.
    close() {
        this.status = RequestStatus.CLOSED;
    }
}

module.exports = Request;
module.exports.RequestKind = RequestKind;
module.exports.RequestStatus = RequestStatus;
