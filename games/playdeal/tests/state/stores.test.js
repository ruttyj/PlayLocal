import { assert } from 'chai';
import CollectionStore from '../../src/state/CollectionStore.js';
import { RequestStore } from '@play/core';
import { createRequest } from '../../src/state/Request.js';

describe('CollectionStore', () => {
    it('gives out ids from 1 and records the owner', () => {
        const collections = new CollectionStore();

        assert.equal(collections.create(2), 1);
        assert.equal(collections.create(1), 2);
        assert.equal(collections.ownerOf(1), 2);
        assert.equal(collections.ownerOf(2), 1);
    });

    it("idsOf lists one owner's collections, oldest first", () => {
        const collections = new CollectionStore();
        collections.create(1);
        collections.create(2);
        collections.create(1);

        assert.deepEqual(collections.idsOf(1), [1, 3]);
        assert.deepEqual(collections.idsOf(3), []);
    });

    it('remove forgets a collection and never reuses its id', () => {
        const collections = new CollectionStore();
        collections.create(1);
        collections.remove(1);

        assert.isFalse(collections.has(1));
        assert.isNull(collections.ownerOf(1));
        assert.deepEqual(collections.idsOf(1), []);
        assert.equal(collections.create(1), 2);
    });

    it('remove throws on a missing collection', () => {
        const collections = new CollectionStore();

        assert.throws(() => collections.remove(1), /No collection/);
    });
});

// The rest of RequestStore is tested in Request.test.js.
describe('RequestStore', () => {
    it('starts with no unresolved requests', () => {
        assert.isFalse(new RequestStore(createRequest).hasUnresolved());
    });
});
