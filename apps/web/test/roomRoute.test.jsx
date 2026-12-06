// The room screen across matches, fed over a fake socket the way the server feeds it: starting a
// match sends the room (status playing, the new match's id) and then, as a separate message, the
// new match's first update. The screen renders in between and must not draw the previous match's
// update as the new one.
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameRuntime } from '@play/core';
import { playDeal } from '@play/game-playdeal';
import { playFlip } from '@play/game-playflip';
import { playCuesFor } from '@play/ui-kit';

vi.mock('@play/ui-kit', async (importOriginal) => {
    const original = await importOriginal();
    return { ...original, playCuesFor: vi.fn() };
});

vi.mock('@/api/queries.js', () => ({
    useIdentity: () => ({ isPending: false, error: null, data: { playerId: 'p1', displayName: 'Jo' } }),
    useGames: () => ({ data: [] }),
    joinRoomByCode: vi.fn(),
}));

const { joinRoomByCode } = await import('@/api/queries.js');
const { RoomRoute } = await import('@/routes/RoomRoute.jsx');
const { ErrorBoundary } = await import('@/components/ErrorBoundary.jsx');

// --- A socket the test drives -------------------------------------------------------

class FakeSocket {
    static latest = null;

    constructor() {
        this.readyState = 0;
        FakeSocket.latest = this;
    }

    send() {}

    close() {
        this.readyState = 3;
    }
}

function serverSends(message) {
    act(() => {
        FakeSocket.latest.onmessage({ data: JSON.stringify(message) });
    });
}

function openSocket() {
    act(() => {
        FakeSocket.latest.readyState = 1;
        FakeSocket.latest.onopen();
    });
}

// --- Rooms and matches ----------------------------------------------------------------

const MEMBERS = [
    { playerId: 'p1', displayName: 'Jo', seat: 1, role: 'host', ready: true, online: true },
    { playerId: 'p2', displayName: 'Mia', seat: 2, role: 'player', ready: true, online: true },
];
const SEATS = [{ seat: 1, playerId: 'p1' }, { seat: 2, playerId: 'p2' }];
const DEFINITIONS = { playdeal: playDeal, playflip: playFlip };

function roomView(roomId, gameId, status, matchId, outcome = null) {
    return {
        id: roomId,
        code: 'ABCD',
        gameId,
        status,
        hostPlayerId: 'p1',
        options: {},
        members: MEMBERS,
        match: { id: matchId, gameId, status: outcome ? 'finished' : 'active', seats: SEATS, outcome },
    };
}

/** Seat 1's MatchUpdate for a fresh match of the game, as the server would build it. */
function matchUpdate(gameId, matchId, { events = [], commandCount = 0 } = {}) {
    const definition = DEFINITIONS[gameId];
    const runtime = GameRuntime.create(definition, { players: [1, 2], options: { ...definition.defaultOptions }, seed: matchId });
    return {
        matchId,
        gameId,
        seat: 1,
        events,
        view: runtime.view(1),
        legalActions: runtime.legalActions(1),
        legalMoves: runtime.legalMoves(1),
        outcome: null,
        commandCount,
    };
}

/** The room's message, then its match's, the order the server sends them in. */
function startsMatch(roomId, gameId, matchId) {
    serverSends({ type: 'room', roomId, epoch: 'e1', seq: 10, room: roomView(roomId, gameId, 'playing', matchId) });
}

function updates(roomId, match) {
    serverSends({ type: 'match', roomId, epoch: 'e1', seq: 11, match });
}

async function joinRoom(room) {
    joinRoomByCode.mockResolvedValue(room);
    const queryClient = new QueryClient();
    const utils = render(
        <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={['/r/ABCD']}>
                <Routes>
                    <Route path="/r/:code" element={<RoomRoute />} />
                </Routes>
            </MemoryRouter>
        </QueryClientProvider>,
    );
    await waitFor(() => expect(FakeSocket.latest).not.toBeNull());
    openSocket();
    return utils;
}

const tableOf = (container, gameId) => {
    const className = gameId === 'playdeal' ? '.pd-table' : '.pf-table';
    return container.querySelector(className);
};

beforeAll(() => {
    vi.stubGlobal('WebSocket', FakeSocket);
});

afterAll(() => {
    vi.unstubAllGlobals();
});

beforeEach(() => {
    playCuesFor.mockClear();
});

// --- Tests --------------------------------------------------------------------------

describe('the room screen across matches', () => {
    it('switching game: the old game\'s update arriving first never reaches the new game\'s table', async () => {
        const roomId = 'room-switch';
        const { container } = await joinRoom(roomView(roomId, 'playflip', 'playing', 'm1'));

        // Both tables load once in this session, so later they render without suspending.
        updates(roomId, matchUpdate('playflip', 'm1'));
        await waitFor(() => expect(tableOf(container, 'playflip')).not.toBeNull());
        startsMatch(roomId, 'playdeal', 'm2');
        updates(roomId, matchUpdate('playdeal', 'm2'));
        await waitFor(() => expect(tableOf(container, 'playdeal')).not.toBeNull());
        startsMatch(roomId, 'playflip', 'm3');
        updates(roomId, matchUpdate('playflip', 'm3'));
        await waitFor(() => expect(tableOf(container, 'playflip')).not.toBeNull());

        // Back to PlayDeal: the room arrives while the last update is still PlayFlip's.
        startsMatch(roomId, 'playdeal', 'm4');
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByLabelText('Loading the table')).toBeInTheDocument();

        updates(roomId, matchUpdate('playdeal', 'm4'));
        await waitFor(() => expect(tableOf(container, 'playdeal')).not.toBeNull());
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('a rematch doesn\'t play the last match\'s final cues again', async () => {
        const roomId = 'room-rematch';
        const outcome = { winners: [1] };
        const finalEvent = { type: 'lastMatchFinalPlay', playerId: 1 };
        const finalUpdate = { ...matchUpdate('playdeal', 'm1', { events: [finalEvent], commandCount: 120 }), outcome };
        await joinRoom(roomView(roomId, 'playdeal', 'finished', 'm1', outcome));
        updates(roomId, finalUpdate);
        await screen.findByRole('list', { name: 'Ranking' });
        playCuesFor.mockClear();

        startsMatch(roomId, 'playdeal', 'm2');
        updates(roomId, matchUpdate('playdeal', 'm2'));
        await waitFor(() => expect(playCuesFor).toHaveBeenCalled());

        for (const [events] of playCuesFor.mock.calls) {
            expect(events).not.toContainEqual(finalEvent);
        }
        // The new match's first turn still chimes.
        expect(playCuesFor).toHaveBeenCalledWith([{ type: 'turnStarted', playerId: 1 }], 1, expect.any(Object), expect.any(Object));
    });
});

describe('ErrorBoundary', () => {
    function Broken() {
        throw new Error('A table drawn from a view it cannot read');
    }

    it('shows a reload notice instead of a blank page when a child throws', () => {
        // React logs the caught error; the notice is what matters here.
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            render(
                <ErrorBoundary>
                    <Broken />
                </ErrorBoundary>,
            );
            expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
            expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
        } finally {
            quiet.mockRestore();
        }
    });
});
