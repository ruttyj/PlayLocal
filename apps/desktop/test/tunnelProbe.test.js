import { test } from 'node:test';
import assert from 'node:assert/strict';

import { waitForPublicUrl } from '../src/main/tunnelProbe.js';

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

test('resolves true at the first answer when one is enough', async () => {
    const { check, calls } = scriptedCheck([true]);

    const isAnswering = await waitForPublicUrl({ url: URL_A, signal: new AbortController().signal, check, settleMs: 0, requiredAnswers: 1 });

    assert.equal(isAnswering, true);
    assert.deepEqual(calls, [URL_A]);
});

test('keeps checking until the URL answers', async () => {
    const { check, calls } = scriptedCheck([false, false, true]);

    const isAnswering = await waitForPublicUrl({
        url: URL_A,
        signal: new AbortController().signal,
        check,
        settleMs: 0,
        intervalMs: 1,
        requiredAnswers: 1,
    });

    assert.equal(isAnswering, true);
    assert.equal(calls.length, 3);
});

test('a failed check restarts the count of answers in a row', async () => {
    const { check, calls } = scriptedCheck([true, true, false, true]);

    const isAnswering = await waitForPublicUrl({
        url: URL_A,
        signal: new AbortController().signal,
        check,
        settleMs: 0,
        intervalMs: 1,
        requiredAnswers: 3,
    });

    assert.equal(isAnswering, true);
    assert.equal(calls.length, 6);
});

test('gives up with false once the timeout has passed', async () => {
    const { check } = scriptedCheck([false]);
    const clock = { now: 0 };
    const advancingCheck = async (url) => {
        clock.now += 400;
        return check(url);
    };

    const isAnswering = await waitForPublicUrl({
        url: URL_A,
        signal: new AbortController().signal,
        check: advancingCheck,
        now: () => clock.now,
        settleMs: 0,
        intervalMs: 1,
        timeoutMs: 1000,
    });

    assert.equal(isAnswering, false);
});

test('aborting while waiting between checks rejects with the reason', async () => {
    const { check } = scriptedCheck([false]);
    const controller = new AbortController();
    const reason = new Error('cloudflared exited with code 1');

    const waiting = waitForPublicUrl({ url: URL_A, signal: controller.signal, check, settleMs: 0, intervalMs: 60 * 1000, timeoutMs: 10 * 60 * 1000 });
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
