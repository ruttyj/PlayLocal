// The players in a game. Ids are numbers starting at 1, given out in join order.
// Hands and banks are zones (hand:<id>, bank:<id>), so they aren't kept here.
class PlayerStore {
    constructor() {
        this._ids = [];
        this._nextId = 1;
    }

    // Adds a player and returns their new id.
    add() {
        const playerId = this._nextId;
        this._nextId += 1;
        this._ids.push(playerId);
        return playerId;
    }

    // In join order, which is also turn order.
    ids() {
        return [...this._ids];
    }

    has(playerId) {
        return this._ids.includes(playerId);
    }

    count() {
        return this._ids.length;
    }
}

module.exports = PlayerStore;
