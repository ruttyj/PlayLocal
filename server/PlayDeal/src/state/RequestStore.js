const Request = require('./Request');

// Every request made in the game (D2), kept after they close as history for the client.
// Ids are numbers starting at 1 and are never reused.
class RequestStore {
    constructor() {
        this._requests = new Map(); // requestId -> Request, in creation order
        this._nextId = 1;
    }

    // fields: the Request constructor's fields without id. Returns the new Request.
    create(fields) {
        const request = new Request({ ...fields, id: this._nextId });
        this._nextId += 1;
        this._requests.set(request.id, request);
        return request;
    }

    // Commands carry ids from clients, so an unknown or malformed id is simply not there.
    has(requestId) {
        return this._requests.has(requestId);
    }

    // The Request, or null when there's no such request.
    get(requestId) {
        return this._requests.get(requestId) || null;
    }

    // Every request, oldest first.
    all() {
        return [...this._requests.values()];
    }

    // True while any request is open or still has cards to hand over: the turn is then in the
    // responses phase (D1).
    hasUnresolved() {
        for (const request of this._requests.values()) {
            if (request.isUnresolved()) {
                return true;
            }
        }
        return false;
    }
}

module.exports = RequestStore;
