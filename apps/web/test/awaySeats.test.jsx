// Getting back into a match that is on. A device that isn't one of its players sees who is away and
// can take that seat; the device that had the seat hears it moved; the others hear who came back.
// Only the server is faked: by its answers, and by a socket the test drives.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomRoute } from '@/routes/RoomRoute.jsx';

const ME = { playerId: 'me', displayName: 'Jo', isServerHost: false };
const JORDAN_AWAY = { seat: 1, displayName: 'Jordan' };
const JANICE_AWAY = { seat: 2, displayName: 'Janice' };
const NOBODY_AWAY = /shows up here once nobody has been on it for 30 seconds/;

// --- The server's answers -----------------------------------------------------------

// `sent` is what was asked of the server, in order: ['POST /api/...', body].
let sent;
let answers;

function refuse(status, code, extra = {}) {
    return Response.json({ code, message: `Refused: ${code}`, ...extra }, { status });
}

const matchIsOn = (...awaySeats) => refuse(409, 'wrong_status', { status: 'playing', awaySeats });
const seatHasMoved = (...awaySeats) => refuse(409, 'seat_moved', { status: 'playing', awaySeats });

const bodiesOf = (request) => sent.filter(([name]) => name === request).map(([, body]) => body);

// --- The server's socket ------------------------------------------------------------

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

function openSocket() {
    act(() => {
        FakeSocket.latest.readyState = 1;
        FakeSocket.latest.onopen();
    });
}

function serverSends(message) {
    act(() => FakeSocket.latest.onmessage({ data: JSON.stringify(message) }));
}

function connectionDrops() {
    act(() => {
        FakeSocket.latest.readyState = 3;
        FakeSocket.latest.onclose();
    });
}

/** A room mid-match with `players` ([playerId, name], from seat 1). Each test uses its own room id. */
function roomView(id, players) {
    const members = [];
    const seats = [];
    for (const [index, [playerId, displayName]] of players.entries()) {
        const seat = index + 1;
        members.push({ playerId, displayName, seat, role: seat === 1 ? 'host' : 'player', ready: false, online: true, voiceMuted: false });
        seats.push({ seat, playerId });
    }
    return {
        id,
        code: 'ABCD',
        status: 'playing',
        gameId: 'playskip',
        options: {},
        hostPlayerId: players[0][0],
        version: 1,
        members,
        match: { id: 'm1', gameId: 'playskip', status: 'active', seats, outcome: null },
        voice: { enabled: false, participants: [] },
    };
}

// --- The page -----------------------------------------------------------------------

function openLink() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={['/r/ABCD']}>
                <Routes>
                    <Route path="/r/:code" element={<RoomRoute />} />
                </Routes>
            </MemoryRouter>
            <Toaster />
        </QueryClientProvider>,
    );
}

/** Opens the link as a member of `room`, connected. */
async function openAsMember(room) {
    answers['POST /api/rooms/join'] = () => Response.json({ room });
    openLink();
    await screen.findByLabelText('Loading the table');
    openSocket();
}

const findRow = (name) => screen.findByRole('button', { name: new RegExp(`I'm ${name}`) });
const queryRows = () => screen.queryAllByRole('button', { name: /I'm / });

beforeAll(() => {
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('fetch', async (path, { method, body }) => {
        const request = `${method} ${path}`;
        sent.push([request, body && JSON.parse(body)]);
        return answers[request]();
    });
});
afterAll(() => {
    vi.unstubAllGlobals();
});

beforeEach(() => {
    sent = [];
    answers = {
        'GET /api/identity': () => Response.json(ME),
        'GET /api/games': () => Response.json({ games: [] }),
        'POST /api/rooms/join': () => matchIsOn(JORDAN_AWAY, JANICE_AWAY),
    };
});
afterEach(() => {
    vi.useRealTimers();
    act(() => toast.dismiss());
});

// --- Tests --------------------------------------------------------------------------

describe('the "Match in progress" page', () => {
    it('gives a player who is away their seat back, after asking', async () => {
        answers['POST /api/rooms/take-seat'] = () => Response.json({ room: roomView('room-taken', [['p1', 'Jordan'], ['me', 'Jo']]) });
        openLink();

        const row = await findRow('Janice');
        expect(row).toHaveTextContent('Seat 2');
        expect(queryRows()).toHaveLength(2);
        fireEvent.click(row);
        await screen.findByRole('dialog', { name: 'Take Janice\'s seat?' });
        expect(bodiesOf('POST /api/rooms/take-seat')).toEqual([]);

        fireEvent.click(screen.getByRole('button', { name: 'Take the seat' }));
        await screen.findByLabelText('Loading the table');
        expect(bodiesOf('POST /api/rooms/take-seat')).toEqual([{ code: 'ABCD', seat: 2 }]);
        expect(bodiesOf('POST /api/rooms/join')).toHaveLength(1);
    });

    it('takes nothing when the question is cancelled', async () => {
        openLink();
        fireEvent.click(await findRow('Jordan'));
        fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(bodiesOf('POST /api/rooms/take-seat')).toEqual([]);
    });

    it('says when a seat will show up while nobody is away', async () => {
        answers['POST /api/rooms/join'] = () => matchIsOn();
        openLink();

        await screen.findByRole('heading', { name: 'Match in progress' });
        expect(screen.getByText(NOBODY_AWAY)).toBeInTheDocument();
        expect(queryRows()).toEqual([]);
    });

    it('says why a seat was refused, and looks again who is away', async () => {
        openLink();
        fireEvent.click(await findRow('Janice'));
        answers['POST /api/rooms/take-seat'] = () => refuse(409, 'seat_in_use');
        answers['POST /api/rooms/join'] = () => matchIsOn(JORDAN_AWAY);
        fireEvent.click(await screen.findByRole('button', { name: 'Take the seat' }));

        await screen.findByText('Refused: seat_in_use');
        await waitFor(() => expect(queryRows()).toHaveLength(1));
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('keeps the question open while it tries the room again', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        openLink();
        fireEvent.click(await findRow('Janice'));
        const question = await screen.findByRole('dialog', { name: 'Take Janice\'s seat?' });

        // This try is still on its way when we look, then finds Janice back.
        let answerJoin;
        answers['POST /api/rooms/join'] = () => new Promise((resolve) => {
            answerJoin = resolve;
        });
        await act(() => vi.advanceTimersByTimeAsync(5000));
        expect(bodiesOf('POST /api/rooms/join')).toHaveLength(2);
        expect(question).toBeInTheDocument();

        answerJoin(matchIsOn(JORDAN_AWAY));
        await waitFor(() => expect(screen.queryByText('I\'m Janice')).toBeNull());
        expect(question).toBeInTheDocument();
    });
});

describe('a seat that changed hands', () => {
    it('is named to the others at the table, whether its player came back or someone else sat down', async () => {
        const room = roomView('room-others', [['me', 'Jo'], ['p2', 'Janice'], ['p3', 'Mia']]);
        await openAsMember(room);

        const after = roomView('room-others', [['me', 'Jo'], ['p8', 'Janice'], ['p9', 'Bob']]);
        serverSends({ type: 'room', roomId: 'room-others', epoch: 'e1', seq: 2, room: after });

        await screen.findByText('Janice is back in the game.');
        await screen.findByText('Bob took over Mia\'s seat.');
    });

    it('is not taken up again by the device that had it until someone asks', async () => {
        await openAsMember(roomView('room-moved', [['me', 'Jo'], ['p2', 'Janice']]));
        serverSends({ type: 'error', roomId: 'room-moved', code: 'seat_moved', message: 'Moved' });

        await screen.findByRole('heading', { name: 'Your seat moved' });
        expect(bodiesOf('POST /api/rooms/join')).toHaveLength(1);

        answers['POST /api/rooms/join'] = () => seatHasMoved();
        fireEvent.click(screen.getByRole('button', { name: 'Open the room again' }));
        await screen.findByText(NOBODY_AWAY);
        expect(screen.getByRole('heading', { name: 'Your seat moved' })).toBeInTheDocument();
        expect(bodiesOf('POST /api/rooms/join')).toHaveLength(2);
    });
});

// Last in the file: these leave the page's one socket down.
describe('a connection that stays down', () => {
    it('keeps a player in the room while the server can\'t be reached, and asks for a name once it no longer knows them', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await openAsMember(roomView('room-dropped', [['me', 'Jo'], ['p2', 'Janice']]));
        answers['GET /api/identity'] = () => Promise.reject(new TypeError('Failed to fetch'));
        connectionDrops();

        await act(() => vi.advanceTimersByTimeAsync(5000));
        expect(bodiesOf('GET /api/identity')).toHaveLength(2);
        expect(screen.getByLabelText('Loading the table')).toBeInTheDocument();

        // A link from the host signed another device in as this player.
        answers['GET /api/identity'] = () => refuse(401, 'unauthenticated');
        await act(() => vi.advanceTimersByTimeAsync(5000));
        await screen.findByRole('dialog', { name: 'Join the room' });
    });
});
