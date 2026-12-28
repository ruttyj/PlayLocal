import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { ERROR_CODE, REALTIME_PATH } from '@play/protocol';
import { HttpClient, startTestServer } from '../support/httpHarness.js';
import { TEST_HOST_TOKEN } from '../support/serviceFixture.js';

// What the launcher and the web client need beyond rooms: GET /api/config, the launcher's
// host-token routes under /api/host, landing on ?hostToken=, and the WebSocket Origin check.

let server;
before(async () => {
    server = await startTestServer();
});
after(async () => {
    await server.close();
});

const newClient = () => new HttpClient(server.baseUrl);

/** A request to /api/host with the host token (or `token`) as a bearer token. */
async function hostRequest(method, path, { token = TEST_HOST_TOKEN, body } = {}) {
    const headers = { authorization: `Bearer ${token}` };
    let payload;
    if (body !== undefined) {
        headers['content-type'] = 'application/json';
        payload = JSON.stringify(body);
    }

    const response = await fetch(`${server.baseUrl}/api/host${path}`, { method, headers, body: payload });
    return { status: response.status, body: await response.json() };
}

const setPublicUrl = (publicUrl) => hostRequest('PUT', '/public-url', { body: { publicUrl } });

/**
 * Opens a realtime socket with `cookieHeader` and, when given, an Origin header. Resolves with
 * the upgrade's status: 101 when the socket opened, else the refusal's status and body.
 */
function tryUpgrade(cookieHeader, origin) {
    const headers = { cookie: cookieHeader };
    if (origin !== undefined) {
        headers.origin = origin;
    }

    const url = `${server.baseUrl.replace('http', 'ws')}${REALTIME_PATH}`;
    const socket = new WebSocket(url, { headers });
    return new Promise((resolve, reject) => {
        socket.once('open', () => {
            socket.close();
            resolve({ status: 101 });
        });
        socket.once('unexpected-response', (request, response) => {
            let text = '';
            response.on('data', (chunk) => {
                text += chunk;
            });
            response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(text) }));
        });
        socket.once('error', reject);
    });
}

describe('GET /api/config', () => {
    it('answers without an identity, with no public URL until the launcher sets one', async () => {
        await setPublicUrl(null);
        const response = await newClient().get('/api/config');
        assert.equal(response.status, 200);
        assert.deepEqual(response.body, { publicUrl: null, allowGuestRooms: false });
    });

    it('shows the public URL the launcher set, as an origin, and drops it when cleared', async () => {
        const set = await setPublicUrl('https://x.trycloudflare.com/');
        assert.deepEqual(set.body, { publicUrl: 'https://x.trycloudflare.com' });
        assert.equal((await newClient().get('/api/config')).body.publicUrl, 'https://x.trycloudflare.com');

        await setPublicUrl(null);
        assert.equal((await newClient().get('/api/config')).body.publicUrl, null);
    });
});

describe('/api/host', () => {
    it('refuses a missing or wrong host token, and a host cookie instead of the token', async () => {
        const wrong = await hostRequest('GET', '/rooms', { token: 'wrong' });
        assert.equal(wrong.status, 403);
        assert.equal(wrong.body.code, ERROR_CODE.NOT_SERVER_HOST);

        const host = newClient();
        await host.identify('Host', TEST_HOST_TOKEN);
        assert.equal((await host.get('/api/host/rooms')).status, 403);
    });

    it('PUT /public-url refuses anything but an http(s) URL or null', async () => {
        const refused = await setPublicUrl('javascript:alert(1)');
        assert.equal(refused.status, 400);
        assert.equal(refused.body.code, ERROR_CODE.BAD_REQUEST);
        assert.equal((await hostRequest('PUT', '/public-url', { body: {} })).status, 400);
    });

    it('GET /rooms lists every open room with its game name and players, without being a player', async () => {
        const host = newClient();
        const { playerId: hostId } = await host.identify('Host', TEST_HOST_TOKEN);
        const { room } = (await host.post('/api/rooms', { gameId: 'climb' })).body;
        const guest = newClient();
        const { playerId: guestId } = await guest.identify('Guest');
        await guest.post('/api/rooms/join', { code: room.code });

        const response = await hostRequest('GET', '/rooms');

        assert.equal(response.status, 200);
        const listed = response.body.rooms.find((entry) => entry.id === room.id);
        assert.deepEqual(listed, {
            id: room.id,
            code: room.code,
            gameId: 'climb',
            gameName: 'Climb',
            status: 'lobby',
            players: 2,
            online: 0,
            members: [
                { playerId: hostId, displayName: 'Host', online: false },
                { playerId: guestId, displayName: 'Guest', online: false },
            ],
            matchStatus: null,
        });
    });
});

describe('landing on ?hostToken=', () => {
    it('POST /api/identity/host checks the token before the identity: 403 wrong, 401 no name yet', async () => {
        const visitor = newClient();
        const wrong = await visitor.post('/api/identity/host', { hostToken: 'wrong' });
        assert.equal(wrong.status, 403);
        assert.equal(wrong.body.code, ERROR_CODE.NOT_SERVER_HOST);

        const nameless = await visitor.post('/api/identity/host', { hostToken: TEST_HOST_TOKEN });
        assert.equal(nameless.status, 401);
        assert.equal(nameless.body.code, ERROR_CODE.UNAUTHENTICATED);
        assert.equal(visitor.cookieHeader, '');
    });

    it('with no name yet, the token goes with the name to POST /api/identity', async () => {
        const visitor = newClient();
        const identity = await visitor.identify('Host', TEST_HOST_TOKEN);
        assert.equal(identity.isServerHost, true);
        assert.match(visitor.cookieHeader, /play_host=/);
    });

    it('a guest who already has a name becomes host through POST /api/identity/host', async () => {
        const guest = newClient();
        await guest.identify('Sam');
        const response = await guest.post('/api/identity/host', { hostToken: TEST_HOST_TOKEN });
        assert.equal(response.status, 200);
        assert.equal(response.body.isServerHost, true);
        assert.equal((await guest.get('/api/identity')).body.isServerHost, true);
    });
});

describe('the WebSocket Origin check', () => {
    it('accepts the same origin and no origin, and refuses another site', async () => {
        const client = newClient();
        await client.identify('Sam');
        const sameOrigin = server.baseUrl;

        assert.equal((await tryUpgrade(client.cookieHeader, sameOrigin)).status, 101);
        assert.equal((await tryUpgrade(client.cookieHeader)).status, 101);

        const refused = await tryUpgrade(client.cookieHeader, 'https://evil.example');
        assert.equal(refused.status, 403);
        assert.equal(refused.body.code, ERROR_CODE.FORBIDDEN_ORIGIN);
    });

    it('accepts the public URL only while it is set', async () => {
        const client = newClient();
        await client.identify('Sam');
        const tunnelOrigin = 'https://x.trycloudflare.com';

        await setPublicUrl(tunnelOrigin);
        assert.equal((await tryUpgrade(client.cookieHeader, tunnelOrigin)).status, 101);

        await setPublicUrl(null);
        assert.equal((await tryUpgrade(client.cookieHeader, tunnelOrigin)).status, 403);
    });
});
