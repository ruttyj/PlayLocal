import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HttpClient, RealtimeClient, startTestServer } from '../support/httpHarness.js';
import { makeDataDir, removeDataDir } from '../support/serviceFixture.js';

// Real WebSocket upgrades against a real server: each player and each address may only hold
// so many sockets open at once.

const cleanups = [];
afterEach(async () => {
    while (cleanups.length > 0) {
        await cleanups.pop()();
    }
});

async function startServer(connectionLimits) {
    const dataDir = makeDataDir();
    cleanups.push(async () => removeDataDir(dataDir));
    const server = await startTestServer({ dataDir, realtimeConnectionLimits: connectionLimits });
    cleanups.push(() => server.close());
    return server;
}

async function identifiedClient(baseUrl, displayName) {
    const http = new HttpClient(baseUrl);
    await http.identify(displayName);
    return http;
}

async function connect(baseUrl, http, options) {
    const realtime = await RealtimeClient.connect(baseUrl, http, options);
    cleanups.push(async () => realtime.close());
    return realtime;
}

/** Retries `attempt` until it resolves: the server counts a close a moment after the client's. */
async function eventually(attempt, timeoutMs = 2000) {
    const giveUpAt = Date.now() + timeoutMs;
    for (;;) {
        try {
            return await attempt();
        } catch (error) {
            if (Date.now() > giveUpAt) {
                throw error;
            }
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
    }
}

describe('realtime connection limits', () => {
    it('refuses a player more sockets than perPlayer, until one closes', async () => {
        const server = await startServer({ perPlayer: 2, perAddress: 10 });
        const mia = await identifiedClient(server.baseUrl, 'Mia');

        const first = await connect(server.baseUrl, mia);
        await connect(server.baseUrl, mia);
        await assert.rejects(RealtimeClient.connect(server.baseUrl, mia), /429/);

        // Another player is counted on their own.
        await connect(server.baseUrl, await identifiedClient(server.baseUrl, 'Jo'));

        first.close();
        await eventually(() => connect(server.baseUrl, mia));
    });

    it('refuses an address more sockets than perAddress, whichever players hold them', async () => {
        const server = await startServer({ perPlayer: 5, perAddress: 2 });
        const mia = await identifiedClient(server.baseUrl, 'Mia');
        const jo = await identifiedClient(server.baseUrl, 'Jo');

        await connect(server.baseUrl, mia);
        await connect(server.baseUrl, jo);

        await assert.rejects(RealtimeClient.connect(server.baseUrl, jo), /429/);
    });

    // The test server trusts loopback, as it does cloudflared: each player behind the tunnel is
    // counted by the address cloudflared forwards.
    it('counts sockets behind a trusted proxy by the forwarded address', async () => {
        const server = await startServer({ perPlayer: 5, perAddress: 1 });
        const mia = await identifiedClient(server.baseUrl, 'Mia');
        const jo = await identifiedClient(server.baseUrl, 'Jo');
        const fromMia = { headers: { 'x-forwarded-for': '203.0.113.7' } };
        const fromJo = { headers: { 'x-forwarded-for': '198.51.100.4' } };

        await connect(server.baseUrl, mia, fromMia);
        await connect(server.baseUrl, jo, fromJo);

        await assert.rejects(RealtimeClient.connect(server.baseUrl, jo, fromMia), /429/);
    });
});
