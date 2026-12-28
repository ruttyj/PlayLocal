import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, HOST_COOKIE, IDENTITY_COOKIE, LIMITS } from '@play/protocol';
import { HttpClient, RealtimeClient, startTestServer } from '../support/httpHarness.js';
import { TEST_HOST_TOKEN } from '../support/serviceFixture.js';

// Continuing on another device: a guest makes a one-time code on one device, and the device that
// brings it back is signed in as the same guest. The host can make one too, for a guest who has no
// signed-in device left.

let clock;
let server;
beforeEach(async () => {
    clock = new Date('2026-01-01T12:00:00.000Z');
    server = await startTestServer({}, { now: () => clock });
});
afterEach(async () => {
    await server.close();
});

const newDevice = () => new HttpClient(server.baseUrl);
const advance = (ms) => {
    clock = new Date(clock.getTime() + ms);
};

async function makeCode(device) {
    const response = await device.post('/api/identity/resume-code');
    assert.equal(response.status, 200);
    return response.body.code;
}

const redeem = (device, code) => device.post('/api/identity/resume', { code });

/** Asks for a code the way the launcher does. Returns { status, body }. */
async function makeHostCode(playerId, hostToken = TEST_HOST_TOKEN) {
    const response = await fetch(`${server.baseUrl}/api/host/resume-code`, {
        method: 'POST',
        headers: { authorization: `Bearer ${hostToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ playerId }),
    });
    return { status: response.status, body: await response.json() };
}

describe('continuing on another device', () => {
    it('signs the other device in as the same guest, and leaves the first signed in', async () => {
        const computer = newDevice();
        const phone = newDevice();
        const sam = await computer.identify('Sam');

        const response = await redeem(phone, await makeCode(computer));

        assert.equal(response.status, 204);
        assert.deepEqual((await phone.get('/api/identity')).body, sam);
        assert.deepEqual((await computer.get('/api/identity')).body, sam);
    });

    it('says whose code it is, so a device can ask before it stops being someone else', async () => {
        const computer = newDevice();
        const { playerId } = await computer.identify('Sam');
        assert.equal((await makeCode(computer)).split('.')[0], playerId);
    });

    it('makes codes only for a guest', async () => {
        const response = await newDevice().post('/api/identity/resume-code');
        assert.equal(response.status, 401);
        assert.equal(response.body.code, ERROR_CODE.UNAUTHENTICATED);
    });

    it('takes a code once', async () => {
        const computer = newDevice();
        await computer.identify('Sam');
        const code = await makeCode(computer);
        assert.equal((await redeem(newDevice(), code)).status, 204);

        const late = newDevice();
        assert.equal((await redeem(late, code)).status, 404);
        assert.equal((await late.get('/api/identity')).status, 401);
    });

    it('takes a code until it runs out', async () => {
        const computer = newDevice();
        await computer.identify('Sam');

        const inTime = await makeCode(computer);
        advance(LIMITS.RESUME_CODE_LIFETIME_MS - 1);
        assert.equal((await redeem(newDevice(), inTime)).status, 204);

        const tooLate = await makeCode(computer);
        advance(LIMITS.RESUME_CODE_LIFETIME_MS);
        assert.equal((await redeem(newDevice(), tooLate)).status, 404);
    });

    it('replaces a guest\'s last code with their new one, and nobody else\'s', async () => {
        const computer = newDevice();
        const other = newDevice();
        await computer.identify('Sam');
        await other.identify('Mia');

        const othersCode = await makeCode(other);
        const first = await makeCode(computer);
        const second = await makeCode(computer);

        assert.equal((await redeem(newDevice(), first)).status, 404);
        assert.equal((await redeem(newDevice(), second)).status, 204);
        assert.equal((await redeem(newDevice(), othersCode)).status, 204);
    });

    it('answers unknown, used, expired and missing codes alike', async () => {
        const computer = newDevice();
        const { playerId } = await computer.identify('Sam');
        const used = await makeCode(computer);
        await redeem(newDevice(), used);
        const expired = await makeCode(computer);
        advance(LIMITS.RESUME_CODE_LIFETIME_MS);

        const expected = {
            code: ERROR_CODE.NOT_FOUND,
            message: 'That code has expired or was already used. Make a new one on your other device, or ask the host for a link.',
        };
        for (const code of [used, expired, `${playerId}.guess`, '', undefined, null, 7, { toString: 1 }]) {
            const response = await redeem(newDevice(), code);
            assert.equal(response.status, 404);
            assert.deepEqual(response.body, expected);
        }
    });

    it('is not spent by a GET, which link previews send', async () => {
        const computer = newDevice();
        await computer.identify('Sam');
        const code = await makeCode(computer);

        const preview = newDevice();
        await preview.get(`/api/identity/resume?code=${code}`);
        assert.equal(preview.cookieHeader, '');
        assert.equal((await redeem(newDevice(), code)).status, 204);
    });

    it('does not pass on the server host\'s powers', async () => {
        const computer = newDevice();
        const phone = newDevice();
        const host = await computer.identify('Hana', TEST_HOST_TOKEN);
        assert.equal(host.isServerHost, true);

        await redeem(phone, await makeCode(computer));

        assert.deepEqual((await phone.get('/api/identity')).body, { ...host, isServerHost: false });
        assert.match(phone.cookieHeader, new RegExp(`^${IDENTITY_COOKIE}=[^;]+$`));
        assert.doesNotMatch(phone.cookieHeader, new RegExp(HOST_COOKIE));
    });

    it('stops a device that keeps guessing', async () => {
        const guesser = newDevice();
        const statuses = [];
        for (let attempt = 0; attempt < 31; attempt += 1) {
            statuses.push((await redeem(guesser, `guess-${attempt}`)).status);
        }
        assert.equal(statuses.at(-2), 404);
        assert.equal(statuses.at(-1), 429);
    });
});

describe('a code the host makes for a guest', () => {
    // The time limit is for a socket that stays open: waiting for it to close would never end.
    it('signs a new device in as the guest, and ends their old sign-in there and then', { timeout: 5000 }, async () => {
        const oldPhone = newDevice();
        const newPhone = newDevice();
        const sam = await oldPhone.identify('Sam');
        const oldSocket = await RealtimeClient.connect(server.baseUrl, oldPhone);
        const oldSocketClosed = new Promise((resolve) => oldSocket.onClose(resolve));

        const { status, body } = await makeHostCode(sam.playerId);
        assert.equal(status, 200);
        assert.equal(body.lifetimeMs, LIMITS.HOST_RESUME_CODE_LIFETIME_MS);
        assert.equal((await redeem(newPhone, body.code)).status, 204);

        assert.deepEqual((await newPhone.get('/api/identity')).body, sam);
        assert.equal((await oldPhone.get('/api/identity')).status, 401);
        await oldSocketClosed;
    });

    it('leaves everyone else\'s sign-in and sockets alone', async () => {
        const sam = await newDevice().identify('Sam');
        const other = newDevice();
        await other.identify('Mia');
        const socket = await RealtimeClient.connect(server.baseUrl, other);

        await redeem(newDevice(), (await makeHostCode(sam.playerId)).body.code);

        assert.equal((await other.get('/api/identity')).status, 200);
        socket.send({ type: 'ping' });
        await socket.next((message) => message.type === 'pong');
        socket.close();
    });

    it('changes nothing until someone opens it', async () => {
        const phone = newDevice();
        const sam = await phone.identify('Sam');
        const socket = await RealtimeClient.connect(server.baseUrl, phone);

        await makeHostCode(sam.playerId);

        assert.deepEqual((await phone.get('/api/identity')).body, sam);
        socket.send({ type: 'ping' });
        await socket.next((message) => message.type === 'pong');
        socket.close();
    });

    it('works once, until it runs out or a newer one replaces it', async () => {
        const { playerId } = await newDevice().identify('Sam');
        const { code: first } = (await makeHostCode(playerId)).body;
        const { code: second } = (await makeHostCode(playerId)).body;
        assert.equal((await redeem(newDevice(), first)).status, 404);

        advance(LIMITS.HOST_RESUME_CODE_LIFETIME_MS - 1);
        assert.equal((await redeem(newDevice(), second)).status, 204);
        assert.equal((await redeem(newDevice(), second)).status, 404);

        const { code: late } = (await makeHostCode(playerId)).body;
        advance(LIMITS.HOST_RESUME_CODE_LIFETIME_MS);
        assert.equal((await redeem(newDevice(), late)).status, 404);
    });

    it('needs the host token and a guest that exists', async () => {
        const { playerId } = await newDevice().identify('Sam');
        assert.equal((await makeHostCode(playerId, 'wrong')).status, 403);
        assert.equal((await makeHostCode('nobody')).body.code, ERROR_CODE.PLAYER_NOT_FOUND);
        assert.equal((await makeHostCode(undefined)).body.code, ERROR_CODE.BAD_REQUEST);
        assert.equal((await makeHostCode({ id: playerId })).body.code, ERROR_CODE.BAD_REQUEST);
    });
});
