import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWakeLock } from '../src/index.js';

function App() {
    useWakeLock();
    return null;
}

/** What the browser hands out: released by the page or, with the event, by the browser. */
function fakeLock() {
    const lock = new EventTarget();
    lock.released = false;
    lock.release = vi.fn(async () => {
        lock.released = true;
        lock.dispatchEvent(new Event('release'));
    });
    return lock;
}

const settle = () => act(async () => {});

async function setVisibility(value) {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(value);
    fireEvent(document, new Event('visibilitychange'));
    await settle();
}

describe('useWakeLock', () => {
    let locks;
    let request;

    beforeEach(() => {
        locks = [];
        request = vi.fn(async () => {
            const lock = fakeLock();
            locks.push(lock);
            return lock;
        });
        Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    });

    afterEach(() => {
        delete navigator.wakeLock;
        vi.restoreAllMocks();
    });

    it('holds one lock while the page shows and gives it up at the end', async () => {
        const { unmount } = render(<App />);
        await settle();
        fireEvent.click(document.body);
        await settle();
        expect(request.mock.calls).toEqual([['screen']]);

        unmount();
        await settle();
        expect(locks[0].released).toBe(true);
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('asks again when the page is shown again, not while it is hidden', async () => {
        render(<App />);
        await settle();
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        await act(() => locks[0].release());
        expect(request).toHaveBeenCalledTimes(1);

        await setVisibility('visible');
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('asks again when the browser lets go of it while the page shows', async () => {
        render(<App />);
        await settle();
        await act(() => locks[0].release());
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('stays quiet when refused, and asks again on a tap', async () => {
        request.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
        render(<App />);
        await settle();
        expect(locks).toHaveLength(0);

        fireEvent.click(document.body);
        await settle();
        expect(locks).toHaveLength(1);
    });

    it('gives up a lock that arrives after the app is gone', async () => {
        const { unmount } = render(<App />);
        unmount();
        await settle();
        expect(locks[0].released).toBe(true);
    });

    it('does nothing where the browser has no wake lock', () => {
        delete navigator.wakeLock;
        expect(() => render(<App />)).not.toThrow();
    });
});
