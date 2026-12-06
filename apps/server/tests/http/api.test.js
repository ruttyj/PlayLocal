import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, LIMITS } from '@play/protocol';
import { HttpClient, startTestServer } from '../support/httpHarness.js';
import { TEST_HOST_TOKEN, makeDataDir, removeDataDir } from '../support/serviceFixture.js';

// The HTTP API against a real listening server with a file database.

let server;
let dataDir;
before(async () => {
    dataDir = makeDataDir();
    server = await startTestServer({ dataDir });
});
after(async () => {
    await server.close();
    removeDataDir(dataDir);
});

const newClient = () => new HttpClient(server.baseUrl);

describe('public routes', () => {
    it('GET /api/health answers without an identity', async () => {
        const response = await newClient().get('/api/health');
        assert.deepEqual(response.body, { ok: true, games: 4 });
    });

    it('GET /api/games lists the registered games', async () => {
        const response = await newClient().get('/api/games');
        const ids = response.body.games.map((game) => game.id);
        assert.deepEqual(ids, ['playflip', 'playskip', 'playdeal', 'climb']);
        const climb = response.body.games.find((game) => game.id === 'climb');
        assert.deepEqual(climb.defaultOptions, { stockSize: 5 });
    });

    it('unknown /api routes are a JSON 404', async () => {
        const response = await newClient().get('/api/nope');
        assert.equal(response.status, 404);
        assert.equal(response.body.code, ERROR_CODE.NOT_FOUND);
    });
});

describe('voice', () => {
    it('GET /api/voice/ice-servers needs a name, then lists the ICE servers', async () => {
        const client = newClient();
        assert.equal((await client.get('/api/voice/ice-servers')).status, 401);

        await client.identify('Sam');
        const response = await client.get('/api/voice/ice-servers');
        assert.equal(response.status, 200);
        assert.deepEqual(response.body, { iceServers: [{ urls: ['stun:stun.test:3478'] }] });
    });
});

describe('identity', () => {
    it('is 401 before choosing a name', async () => {
        const response = await newClient().get('/api/identity');
        assert.equal(response.status, 401);
        assert.equal(response.body.code, ERROR_CODE.UNAUTHENTICATED);
    });

    it('POST creates a guest with an httpOnly cookie that identifies them after', async () => {
        const client = newClient();
        const created = await client.identify('  Sam  ');
        assert.equal(created.displayName, 'Sam');
        assert.equal(created.isServerHost, false);
        assert.match(client.cookieHeader, /play_id=/);

        const again = await client.get('/api/identity');
        assert.equal(again.body.playerId, created.playerId);
    });

    it('POST again renames the same guest', async () => {
        const client = newClient();
        const created = await client.identify('Sam');
        const renamed = await client.identify('Samantha');
        assert.equal(renamed.playerId, created.playerId);
        assert.equal(renamed.displayName, 'Samantha');
    });

    it('a valid host token makes the guest the server host; a wrong one changes nothing', async () => {
        const host = newClient();
        assert.equal((await host.identify('Host', TEST_HOST_TOKEN)).isServerHost, true);
        assert.equal((await host.get('/api/identity')).body.isServerHost, true);

        const pretender = newClient();
        const refused = await pretender.post('/api/identity', { displayName: 'Nope', hostToken: 'wrong' });
        assert.equal(refused.status, 403);
        assert.equal(pretender.cookieHeader, '');
    });

    it('refuses a bad display name and a tampered cookie', async () => {
        const client = newClient();
        assert.equal((await client.post('/api/identity', { displayName: '' })).status, 400);

        const response = await fetch(`${server.baseUrl}/api/identity`, { headers: { cookie: 'play_id=forged.token.sig' } });
        assert.equal(response.status, 401);
    });
});

describe('body limits', () => {
    it('refuses bad JSON with 400 and a big body with 413', async () => {
        const client = newClient();
        const badJson = await client.request('POST', '/api/identity', '{nope');
        assert.equal(badJson.status, 400);

        const big = await client.post('/api/identity', { displayName: 'x'.repeat(LIMITS.MAX_HTTP_BODY_BYTES) });
        assert.equal(big.status, 413);
        assert.equal(big.body.code, ERROR_CODE.PAYLOAD_TOO_LARGE);
    });
});

describe('rooms', () => {
    it('needs an identity', async () => {
        assert.equal((await newClient().get('/api/rooms')).status, 401);
    });

    it('create, join by code, read, act and list', async () => {
        const host = newClient();
        await host.identify('Host', TEST_HOST_TOKEN);
        const guest = newClient();
        await guest.identify('Guest');

        const created = await host.post('/api/rooms', { gameId: 'climb', options: { stockSize: 2 } });
        assert.equal(created.status, 200);
        const { id: roomId, code } = created.body.room;

        const stranger = newClient();
        await stranger.identify('Stranger');
        assert.equal((await stranger.get(`/api/rooms/${roomId}`)).status, 404);

        const joined = await guest.post('/api/rooms/join', { code: code.toLowerCase() });
        assert.equal(joined.status, 200);
        assert.equal(joined.body.room.members.length, 2);
        assert.equal((await guest.post('/api/rooms/join', { code: 'ABCDEFGH' })).status, 404);

        const ready = await guest.post(`/api/rooms/${roomId}/actions/ready`, { ready: true });
        assert.equal(ready.body.room.members[1].ready, true);

        const started = await host.post(`/api/rooms/${roomId}/actions/start`);
        assert.equal(started.body.room.status, 'playing');

        const match = await guest.get(`/api/rooms/${roomId}/match`);
        assert.equal(match.body.match.seat, 2);
        assert.deepEqual(match.body.match.view.zones['hand:1'], { count: 3 });

        const listed = await guest.get('/api/rooms');
        assert.deepEqual(listed.body.rooms.map((room) => room.id), [roomId]);
    });

    it('refuses create from a guest, and create through the actions route', async () => {
        const guest = newClient();
        await guest.identify('Guest');
        const refused = await guest.post('/api/rooms', {});
        assert.equal(refused.body.code, ERROR_CODE.NOT_SERVER_HOST);

        const viaActions = await guest.post('/api/rooms/anything/actions/create', {});
        assert.equal(viaActions.status, 404);
        assert.equal(viaActions.body.code, ERROR_CODE.UNKNOWN_ACTION);
    });
});
