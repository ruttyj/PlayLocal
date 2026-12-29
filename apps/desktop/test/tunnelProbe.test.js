import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Resolver } from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import https from 'node:https';

import { checkPublicUrl, waitForPublicUrl } from '../src/main/tunnelProbe.js';

const URL_A = 'https://calm-river-1234.trycloudflare.com';

/** A check that answers from `answers` in turn (the last one repeats), counting its calls. */
function scriptedCheck(answers) {
    const calls = [];
    const check = async (url) => {
        calls.push(url);
        return answers[Math.min(calls.length - 1, answers.length - 1)];
    };
    return { check, calls };
}

test('resolves at the first answer when one is enough', async () => {
    const { check, calls } = scriptedCheck([true]);

    await waitForPublicUrl({ url: URL_A, signal: new AbortController().signal, check, settleMs: 0, requiredAnswers: 1 });

    assert.deepEqual(calls, [URL_A]);
});

test('keeps checking until the URL answers', async () => {
    const { check, calls } = scriptedCheck([false, false, true]);

    await waitForPublicUrl({
        url: URL_A,
        signal: new AbortController().signal,
        check,
        settleMs: 0,
        intervalMs: 1,
        requiredAnswers: 1,
    });

    assert.equal(calls.length, 3);
});

test('a failed check restarts the count of answers in a row', async () => {
    const { check, calls } = scriptedCheck([true, true, false, true]);

    await waitForPublicUrl({
        url: URL_A,
        signal: new AbortController().signal,
        check,
        settleMs: 0,
        intervalMs: 1,
        requiredAnswers: 3,
    });

    assert.equal(calls.length, 6);
});

test('checks slow down after the quick ones, and speed up once the URL starts to answer', async (t) => {
    const delays = [];
    t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
        delays.push(ms);
        queueMicrotask(callback);
    });
    const { check } = scriptedCheck([false, false, false, true]);
    const clock = { now: 0 };
    const advancingCheck = async (url) => {
        clock.now += 40;
        return check(url);
    };

    await waitForPublicUrl({
        url: URL_A,
        signal: new AbortController().signal,
        check: advancingCheck,
        now: () => clock.now,
        settleMs: 0,
        intervalMs: 1,
        quickChecksMs: 50,
        slowIntervalMs: 10,
        requiredAnswers: 3,
    });

    assert.deepEqual(delays, [0, 1, 10, 10, 1, 1]);
});

test('says when the URL cannot be checked, and when it can again', async () => {
    const { check } = scriptedCheck([null, false, null, null, null, false, true]);
    const reports = [];

    await waitForPublicUrl({
        url: URL_A,
        signal: new AbortController().signal,
        onCheckable: (isCheckable) => reports.push(isCheckable),
        check,
        settleMs: 0,
        intervalMs: 1,
        uncheckableAfter: 2,
        requiredAnswers: 1,
    });

    // One miss says nothing, and more misses don't repeat it.
    assert.deepEqual(reports, [true, false, true]);
});

test('aborting while waiting between checks rejects with the reason', async () => {
    const { check } = scriptedCheck([false]);
    const controller = new AbortController();
    const reason = new Error('cloudflared exited with code 1');

    const waiting = waitForPublicUrl({ url: URL_A, signal: controller.signal, check, settleMs: 0, intervalMs: 60 * 1000 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort(reason);

    await assert.rejects(waiting, (error) => error === reason);
});

test('aborting before the first check rejects without asking for the URL', async () => {
    const { check, calls } = scriptedCheck([true]);
    const controller = new AbortController();
    const reason = new Error('Hosting stopped');

    const waiting = waitForPublicUrl({ url: URL_A, signal: controller.signal, check, settleMs: 60 * 1000 });
    controller.abort(reason);

    await assert.rejects(waiting, (error) => error === reason);
    assert.equal(calls.length, 0);
});

test('aborting during a check rejects even if the check then succeeds', async () => {
    const controller = new AbortController();
    const reason = new Error('Hosting stopped');
    const check = async () => {
        controller.abort(reason);
        return true;
    };

    await assert.rejects(waitForPublicUrl({ url: URL_A, signal: controller.signal, check, settleMs: 0 }), (error) => error === reason);
});

// --- One check, with the network faked -----------------------------------------------------

/**
 * Fakes the edge: `answers` gives each address the status code it answers with, or null when it
 * can't be reached. Returns the names that were looked up.
 */
function fakeEdge(t, answers) {
    const lookups = [];
    t.mock.method(Resolver.prototype, 'resolve4', async (hostname) => {
        lookups.push(hostname);
        if (answers === null) {
            throw new Error('queryA ETIMEOUT');
        }
        return Object.keys(answers);
    });
    t.mock.method(https, 'request', (url, options, onResponse) => {
        const request = new EventEmitter();
        request.end = () => {
            options.lookup(url.hostname, { all: false }, (_error, address) => {
                if (answers[address] === null) {
                    request.emit('error', new Error('connect ECONNREFUSED'));
                    return;
                }
                onResponse({ statusCode: answers[address], resume() {} });
            });
        };
        return request;
    });
    return lookups;
}

test('a check is true, false or null: works, does not work yet, could not be asked', async (t) => {
    const cases = [
        { answers: { '1.0.0.1': 200, '1.0.0.2': 200 }, expected: true },
        { answers: { '1.0.0.1': 200, '1.0.0.2': 530 }, expected: false },
        { answers: { '1.0.0.1': null, '1.0.0.2': 530 }, expected: false },
        { answers: { '1.0.0.1': 200, '1.0.0.2': null }, expected: null },
        { answers: null, expected: null },
    ];

    for (const { answers, expected } of cases) {
        const lookups = fakeEdge(t, answers);
        assert.equal(await checkPublicUrl(URL_A, new AbortController().signal), expected, JSON.stringify(answers));
        // Looking the new name up would get "no such host" cached for everyone.
        assert.deepEqual(lookups, ['api.trycloudflare.com']);
        t.mock.restoreAll();
    }
});
