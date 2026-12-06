import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../../src/database/Database.js';
import { createRepositories } from '../../src/repositories/index.js';

let database;
let repositories;
beforeEach(() => {
    database = Database.openInMemory();
    repositories = createRepositories(database);
    repositories.players.insert({ id: 'p1', displayName: 'Sam', tokenHash: 'h', createdAt: 't', lastSeen: 't' });
    repositories.rooms.insert({
        id: 'r1', code: 'ABCDEFGH', hostPlayerId: 'p1', gameId: 'climb', options: { stockSize: 2 },
        status: 'lobby', version: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01',
    });
});
afterEach(() => {
    database.close();
});

describe('TableRepository', () => {
    it('reads back what it wrote, decoding JSON columns', () => {
        const room = repositories.rooms.get({ id: 'r1' });
        assert.deepEqual(room.options, { stockSize: 2 });
        assert.equal(repositories.rooms.get({ id: 'missing' }), null);
    });

    it('stores booleans as 0/1 and reads them back as booleans', () => {
        repositories.members.insert({ roomId: 'r1', playerId: 'p1', seat: 1, role: 'host', ready: true, joinedAt: 't', voiceMuted: false });
        const member = repositories.members.get({ roomId: 'r1', playerId: 'p1' });
        assert.equal(member.ready, true);
        assert.equal(database.prepare('SELECT ready FROM room_members').get().ready, 1);
    });

    it('updates only the given fields, and returns null for a missing record', () => {
        const updated = repositories.rooms.update({ id: 'r1' }, { status: 'playing', options: { stockSize: 3 } });
        assert.equal(updated.status, 'playing');
        assert.deepEqual(updated.options, { stockSize: 3 });
        assert.equal(updated.code, 'ABCDEFGH');
        assert.equal(repositories.rooms.update({ id: 'missing' }, { status: 'x' }), null);
    });

    it('refuses to change a key field or an unknown field', () => {
        assert.throws(() => repositories.rooms.update({ id: 'r1' }, { id: 'r2' }), /part of the key/);
        assert.throws(() => repositories.rooms.update({ id: 'r1' }, { colour: 'red' }), /no field colour/);
    });

    it('deletes by key', () => {
        assert.equal(repositories.rooms.delete({ id: 'r1' }), true);
        assert.equal(repositories.rooms.delete({ id: 'r1' }), false);
    });

    it('keeps open room codes unique, but lets a closed room\'s code come round again', () => {
        const another = {
            id: 'r2', code: 'ABCDEFGH', hostPlayerId: 'p1', gameId: 'climb', options: {},
            status: 'lobby', version: 0, createdAt: 't', updatedAt: 't',
        };
        assert.throws(() => repositories.rooms.insert(another), /UNIQUE/);

        repositories.rooms.update({ id: 'r1' }, { status: 'closed' });
        repositories.rooms.insert(another);
        assert.equal(repositories.rooms.findOpenByCode('ABCDEFGH').id, 'r2');
    });

    it('counts stats per player and game', () => {
        repositories.stats.recordResult('p1', 'climb', true);
        repositories.stats.recordResult('p1', 'climb', false);
        assert.deepEqual(repositories.stats.listForPlayer('p1'), [{ playerId: 'p1', gameId: 'climb', played: 2, won: 1 }]);
    });
});
