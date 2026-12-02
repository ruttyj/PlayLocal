import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RealtimeClient, realtimeUrl, retryDelay } from '../src/realtime/RealtimeClient.js';
import { createRoomStore, reduceMessage } from '../src/realtime/roomStore.js';

// A WebSocket stand-in the tests drive by hand.
class FakeSocket {
    constructor(url) {
        this.url = url;
        this.readyState = 0;
        this.sent = [];
        FakeSocket.instances.push(this);
    }

    send(data) {
        this.sent.push(JSON.parse(data));
    }

    close() {
        this.readyState = 3;
    }

    open() {
        this.readyState = 1;
        this.onopen();
    }

    receive(message) {
        this.onmessage({ data: JSON.stringify(message) });
    }

    drop() {
        this.readyState = 3;
        this.onclose();
    }
}
FakeSocket.instances = [];

beforeEach(() => {
    FakeSocket.instances = [];
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

function makeClient(handlers = {}) {
    return new RealtimeClient({ url: 'ws://test/api/realtime', createSocket: (url) => new FakeSocket(url), ...handlers });
}

describe('RealtimeClient', () => {
    it('builds the socket URL from the page location', () => {
        expect(realtimeUrl({ protocol: 'https:', host: 'x.trycloudflare.com' })).toBe('wss://x.trycloudflare.com/api/realtime');
        expect(realtimeUrl({ protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/api/realtime');
    });

    it('backs off between reconnects up to a cap', () => {
        expect([0, 1, 2, 3, 4, 5].map(retryDelay)).toEqual([500, 1000, 2000, 4000, 8000, 8000]);
    });

    it('pairs results with requests', async () => {
        const client = makeClient();
        client.connect();
        const socket = FakeSocket.instances[0];
        socket.open();

        const pending = client.request({ type: 'action', roomId: 'r1', name: 'ready', body: { ready: true } });
        const { requestId } = socket.sent[0];
        socket.receive({ type: 'result', requestId, ok: true, body: { room: { id: 'r1' } } });
        await expect(pending).resolves.toEqual({ room: { id: 'r1' } });
    });

    it('rejects refused requests with the error body', async () => {
        const client = makeClient();
        client.connect();
        const socket = FakeSocket.instances[0];
        socket.open();

        const pending = client.request({ type: 'command', roomId: 'r1', command: { type: 'hit' } });
        socket.receive({
            type: 'result',
            requestId: socket.sent[0].requestId,
            ok: false,
            error: { code: 'command_refused', message: 'No', gameError: { code: 'not_your_turn', message: 'Not your turn' } },
        });
        await expect(pending).rejects.toMatchObject({ code: 'command_refused', gameError: { message: 'Not your turn' } });
    });

    it('fails requests at once when offline', async () => {
        const client = makeClient();
        await expect(client.request({ type: 'ping' })).rejects.toMatchObject({ code: 'network' });
    });

    it('reconnects after a drop and reports its status', () => {
        const statuses = [];
        const onOpen = vi.fn();
        const client = makeClient({ onStatus: (status) => statuses.push(status), onOpen });
        client.connect();
        FakeSocket.instances[0].open();
        FakeSocket.instances[0].drop();

        expect(statuses).toEqual(['connecting', 'open', 'reconnecting']);
        vi.advanceTimersByTime(500);
        expect(FakeSocket.instances).toHaveLength(2);
        FakeSocket.instances[1].open();
        expect(onOpen).toHaveBeenCalledTimes(2);
        expect(statuses.at(-1)).toBe('open');
    });

    it('treats a ping nobody answers as a dead connection and reconnects', () => {
        const statuses = [];
        const client = makeClient({ onStatus: (status) => statuses.push(status) });
        client.connect();
        const socket = FakeSocket.instances[0];
        socket.open();

        // The first ping is answered, so the connection stays.
        vi.advanceTimersByTime(25_000);
        socket.receive({ type: 'pong' });
        vi.advanceTimersByTime(10_000);
        expect(statuses.at(-1)).toBe('open');

        // The next one isn't: the socket stays OPEN but the server has gone quiet.
        vi.advanceTimersByTime(15_000);
        expect(socket.sent.filter((message) => message.type === 'ping')).toHaveLength(2);
        vi.advanceTimersByTime(9_999);
        expect(statuses.at(-1)).toBe('open');
        vi.advanceTimersByTime(1);
        expect(statuses.at(-1)).toBe('reconnecting');
        expect(socket.readyState).toBe(3);

        vi.advanceTimersByTime(500);
        expect(FakeSocket.instances).toHaveLength(2);
    });

    it('counts any message from the server as an answer to a ping', () => {
        const statuses = [];
        const client = makeClient({ onStatus: (status) => statuses.push(status) });
        client.connect();
        const socket = FakeSocket.instances[0];
        socket.open();

        vi.advanceTimersByTime(25_000);
        socket.receive({ type: 'room', roomId: 'r1', epoch: 'e1', seq: 2, room: { id: 'r1' } });
        vi.advanceTimersByTime(10_000);
        expect(statuses.at(-1)).toBe('open');
    });

    it('treats a request that times out as a dead connection, ignoring the old socket after', async () => {
        const onMessage = vi.fn();
        const statuses = [];
        const client = makeClient({ onMessage, onStatus: (status) => statuses.push(status) });
        client.connect();
        const socket = FakeSocket.instances[0];
        socket.open();

        const pending = client.request({ type: 'command', roomId: 'r1', command: { type: 'hit' } });
        const rejected = expect(pending).rejects.toMatchObject({ code: 'timeout' });
        vi.advanceTimersByTime(10_000);
        await rejected;
        expect(statuses.at(-1)).toBe('reconnecting');

        // The dead socket's late close and messages change nothing.
        socket.receive({ type: 'room', roomId: 'r1', epoch: 'e1', seq: 2, room: { id: 'r1' } });
        socket.drop();
        expect(onMessage).not.toHaveBeenCalled();
        vi.advanceTimersByTime(500);
        expect(FakeSocket.instances).toHaveLength(2);
        FakeSocket.instances[1].open();
        expect(statuses.at(-1)).toBe('open');
    });

    it('does not reconnect after close()', () => {
        const client = makeClient();
        client.connect();
        FakeSocket.instances[0].open();
        client.close();
        vi.advanceTimersByTime(10_000);
        expect(FakeSocket.instances).toHaveLength(1);
    });
});

describe('room store', () => {
    function makeStore() {
        return createRoomStore({ createClient: (handlers) => makeClient(handlers) });
    }

    it('subscribes on open with its last position and tracks room and match', () => {
        const store = makeStore();
        store.getState().subscribe('r1', { id: 'r1', status: 'lobby' });
        expect(store.getState().rooms.r1.room.status).toBe('lobby');

        const socket = FakeSocket.instances[0];
        socket.open();
        expect(socket.sent[0]).toEqual({ type: 'subscribe', roomId: 'r1' });

        socket.receive({ type: 'subscribed', roomId: 'r1', epoch: 'e1', seq: 4 });
        socket.receive({ type: 'room', roomId: 'r1', epoch: 'e1', seq: 5, room: { id: 'r1', status: 'playing' } });
        socket.receive({ type: 'match', roomId: 'r1', epoch: 'e1', seq: 6, match: { matchId: 'm1' } });
        const entry = store.getState().rooms.r1;
        expect(entry).toMatchObject({ epoch: 'e1', seq: 6, room: { status: 'playing' }, match: { matchId: 'm1' } });
        expect(store.getState().connection).toBe('open');
        expect(store.getState().wasConnected).toBe(true);
    });

    it('resubscribes with its position after a reconnect', () => {
        const store = makeStore();
        store.getState().subscribe('r1');
        FakeSocket.instances[0].open();
        FakeSocket.instances[0].receive({ type: 'room', roomId: 'r1', epoch: 'e1', seq: 9, room: { id: 'r1' } });
        FakeSocket.instances[0].drop();
        expect(store.getState().connection).toBe('reconnecting');

        vi.advanceTimersByTime(500);
        FakeSocket.instances[1].open();
        expect(FakeSocket.instances[1].sent[0]).toEqual({ type: 'subscribe', roomId: 'r1', epoch: 'e1', lastSeq: 9 });
    });

    it('drops the last match\'s update when the room moves on to a new match', () => {
        const entry = { room: { id: 'r1', match: { id: 'm1' } }, match: { matchId: 'm1' }, epoch: 'e1', seq: 3, removed: null, error: null };
        let state = { rooms: { r1: entry } };

        const sameMatch = reduceMessage(state, { type: 'room', roomId: 'r1', epoch: 'e1', seq: 4, room: { id: 'r1', status: 'finished', match: { id: 'm1' } } });
        expect(sameMatch.rooms.r1.match).toEqual({ matchId: 'm1' });

        state = { ...state, ...reduceMessage(state, { type: 'room', roomId: 'r1', epoch: 'e1', seq: 5, room: { id: 'r1', status: 'playing', match: { id: 'm2' } } }) };
        expect(state.rooms.r1.match).toBeNull();
        state = { ...state, ...reduceMessage(state, { type: 'match', roomId: 'r1', epoch: 'e1', seq: 6, match: { matchId: 'm2' } }) };
        expect(state.rooms.r1.match).toEqual({ matchId: 'm2' });
    });

    it('clears the match on resync and marks removal', () => {
        let state = { rooms: { r1: { room: { id: 'r1' }, match: { matchId: 'm1' }, epoch: 'e1', seq: 3, removed: null, error: null } } };
        state = { ...state, ...reduceMessage(state, { type: 'resync', roomId: 'r1' }) };
        expect(state.rooms.r1.match).toBeNull();
        state = { ...state, ...reduceMessage(state, { type: 'removed', roomId: 'r1' }) };
        expect(state.rooms.r1.removed).toBe('removed');
        expect(reduceMessage(state, { type: 'welcome', epoch: 'e2' })).toBeNull();
    });
});
