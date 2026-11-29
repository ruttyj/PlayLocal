// The players in a game. Ids are whole numbers from 1, in seat order, which is also turn order.
// A player's cards live in zones (such as hand:<id>), so they aren't kept here.
class PlayerStore {
    constructor() {
        this._ids = [];
        this._nextId = 1;
    }

    // Adds a player and returns their id. Without playerId the next unused number is given
    // out (players joining a lobby); a host seating known players passes their ids.
    add(playerId = this._nextId) {
        if (this._ids.includes(playerId)) {
            throw new Error(`Player ${playerId} is already in the game`);
        }

        this._ids.push(playerId);
        this._nextId = Math.max(this._nextId, playerId + 1);
        return playerId;
    }

    // In seat order, which is also turn order.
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

export default PlayerStore;
