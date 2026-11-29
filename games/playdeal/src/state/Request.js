import { Request as CoreRequest, RequestStatus } from '@play/core';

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

// One player asking another for something (D2), on @play/core's Request (a response window).
// A card aimed at several players opens one request per target, all sharing sourceCardId, so
// each target answers on their own. Contesting a request is playing a "No" card on it, so the
// contests are PlayDeal's "No" chain.
class Request extends CoreRequest {
    // fields: the core Request's fields plus sourceCardId, the card that made the request.
    constructor(fields) {
        super(fields);
        this.sourceCardId = fields.sourceCardId;
    }

    // The ids of the players who said "No", in order.
    get noChain() {
        return this.contests;
    }
}

// The request factory PlayDeal hands to @play/core's RequestStore.
const createRequest = (fields) => {
    return new Request(fields);
};

export default Request;
export { RequestKind, RequestStatus, createRequest };
