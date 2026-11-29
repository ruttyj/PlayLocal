import Request from './Request.js';

// Every request made in a match, kept after they end as history for the client. Ids are whole
// numbers from 1 and are never reused.
//
// createRequest: (fields) -> a Request (or subclass), for games whose requests carry more
// (the card that made each one, say). The default makes a plain Request.
class RequestStore {
    constructor(createRequest = createPlainRequest) {
        this._createRequest = createRequest;
        this._requests = new Map(); // requestId -> Request, in creation order
        this._nextId = 1;
    }

    // fields: the request's fields without id. Returns the new request.
    create(fields) {
        const request = this._createRequest({ ...fields, id: this._nextId });
        this._nextId += 1;
        this._requests.set(request.id, request);
        return request;
    }

    // Commands carry ids from clients, so an unknown or malformed id is simply not there.
    has(requestId) {
        return this._requests.has(requestId);
    }

    // The request, or null when there's no such request.
    get(requestId) {
        return this._requests.get(requestId) || null;
    }

    // Every request, oldest first.
    all() {
        return [...this._requests.values()];
    }

    // The open requests waiting on this player's answer, oldest first.
    awaiting(playerId) {
        return this.all().filter(request => request.whoMustRespond() === playerId);
    }

    // True while any request is open or agreed but not carried out: a game usually derives a
    // "responses" phase from this.
    hasUnresolved() {
        for (const request of this._requests.values()) {
            if (request.isUnresolved()) {
                return true;
            }
        }
        return false;
    }
}

const createPlainRequest = (fields) => {
    return new Request(fields);
};

export default RequestStore;
