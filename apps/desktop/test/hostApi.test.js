import { test } from 'node:test';
import assert from 'node:assert/strict';

import { hostApiUrl, hostAuthHeaders, reportPublicUrl, requestResumeCode } from '../src/main/hostApi.js';

test('host routes are on the local server under /api/host', () => {
    assert.equal(hostApiUrl(7100, '/rooms'), 'http://127.0.0.1:7100/api/host/rooms');
});

test('the host token goes as a bearer token', () => {
    assert.deepEqual(hostAuthHeaders('abc'), { authorization: 'Bearer abc' });
});

test('reportPublicUrl PUTs the URL (or null) with the host token', async () => {
    const requests = [];
    const fetch = async (url, init) => {
        requests.push({ url, init });
        return { ok: true, status: 200 };
    };

    await reportPublicUrl({ fetch, port: 7100, hostToken: 'abc', publicUrl: 'https://x.trycloudflare.com' });
    await reportPublicUrl({ fetch, port: 7100, hostToken: 'abc', publicUrl: null });

    assert.equal(requests[0].url, 'http://127.0.0.1:7100/api/host/public-url');
    assert.equal(requests[0].init.method, 'PUT');
    assert.equal(requests[0].init.headers.authorization, 'Bearer abc');
    assert.deepEqual(JSON.parse(requests[0].init.body), { publicUrl: 'https://x.trycloudflare.com' });
    assert.deepEqual(JSON.parse(requests[1].init.body), { publicUrl: null });
});

test('reportPublicUrl throws when the server refuses', async () => {
    const fetch = async () => ({ ok: false, status: 403 });

    await assert.rejects(
        reportPublicUrl({ fetch, port: 7100, hostToken: 'wrong', publicUrl: null }),
        /answered 403/,
    );
});

test('requestResumeCode POSTs the player with the host token and resolves with the code', async () => {
    const requests = [];
    const answer = { code: 'p1.secret', lifetimeMs: 1000 };
    const fetch = async (url, init) => {
        requests.push({ url, init });
        return { ok: true, status: 200, json: async () => answer };
    };

    const result = await requestResumeCode({ fetch, port: 7100, hostToken: 'abc', playerId: 'p1' });

    assert.deepEqual(result, answer);
    assert.equal(requests[0].url, 'http://127.0.0.1:7100/api/host/resume-code');
    assert.equal(requests[0].init.method, 'POST');
    assert.equal(requests[0].init.headers.authorization, 'Bearer abc');
    assert.deepEqual(JSON.parse(requests[0].init.body), { playerId: 'p1' });
});
