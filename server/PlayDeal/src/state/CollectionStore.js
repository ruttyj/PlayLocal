// Who owns each property collection. Ids are numbers starting at 1 and are never reused.
// A collection's cards live in its 'collection:<id>' zone; creating and removing that
// zone is the caller's job, so this store stays independent of ZoneStore.
class CollectionStore {
    constructor() {
        this._owners = new Map(); // collectionId -> ownerId, in creation order
        this._nextId = 1;
    }

    // Records a new collection for ownerId and returns its id.
    create(ownerId) {
        const collectionId = this._nextId;
        this._nextId += 1;
        this._owners.set(collectionId, ownerId);
        return collectionId;
    }

    has(collectionId) {
        return this._owners.has(collectionId);
    }

    // The owner's id, or null when there's no such collection.
    ownerOf(collectionId) {
        if (!this._owners.has(collectionId)) {
            return null;
        }
        return this._owners.get(collectionId);
    }

    // The owner's collection ids, oldest first.
    idsOf(ownerId) {
        const collectionIds = [];
        for (const [collectionId, owner] of this._owners) {
            if (owner === ownerId) {
                collectionIds.push(collectionId);
            }
        }
        return collectionIds;
    }

    // Removing a collection that doesn't exist is a programming error.
    remove(collectionId) {
        if (!this._owners.has(collectionId)) {
            throw new Error(`No collection with id ${collectionId}`);
        }
        this._owners.delete(collectionId);
    }
}

module.exports = CollectionStore;
