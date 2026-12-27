// Continuing on another device: the match screen shows a QR code, and the device that opens its link
// becomes the same guest before the room opens. Only the server is faked, by its answers.
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QrCode } from '@/components/QrCode.jsx';
import { captureResumeCodeFromUrl } from '@/identity/resumeCode.js';
import { MatchScreen } from '@/match/MatchScreen.jsx';
import { RoomRoute } from '@/routes/RoomRoute.jsx';

const ANA = { playerId: 'ana', displayName: 'Ana', isServerHost: false };
const BOB = { playerId: 'bob', displayName: 'Bob', isServerHost: false };
const LINK = 'https://x.trycloudflare.com/r/ABCD?resume=ana.secret';
const EXPIRED = 'That code has expired or was already used.';

// --- The server -------------------------------------------------------------------

// Who this device's cookie says it is, and what was asked of the server ("POST /api/..." in order).
let guest;
let requests;
let answers;

function refuse(status, code, message) {
    return Response.json({ code, message }, { status });
}

/** Redeeming Ana's code: the server's cookie makes this device Ana. */
function becomeAna() {
    guest = ANA;
    return new Response(null, { status: 204 });
}

beforeEach(() => {
    guest = null;
    requests = [];
    answers = {
        'GET /api/identity': () => (guest ? Response.json(guest) : refuse(401, 'unauthenticated')),
        'POST /api/identity/resume': becomeAna,
        'POST /api/identity/resume-code': () => Response.json({ code: 'ana.secret' }),
        'GET /api/config': () => Response.json({ publicUrl: 'https://x.trycloudflare.com' }),
        'GET /api/games': () => Response.json({ games: [] }),
        // A refusal is enough to see that the room was tried, and as whom.
        'POST /api/rooms/join': () => refuse(404, 'room_not_found'),
    };
    vi.stubGlobal('fetch', async (path, { method, body }) => {
        const request = `${method} ${path}`;
        requests.push(request);
        return answers[request](body && JSON.parse(body));
    });
});
afterEach(() => {
    vi.unstubAllGlobals();
});

const wasSent = (request) => requests.includes(request);

function renderWithQueries(element) {
    // The app tries a failed query once more, a second later; the tests don't wait for that.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
}

// --- The device that opens the link -------------------------------------------------

/** Opens the QR code's link, as main.jsx and the router do. */
function openLink() {
    const history = { state: null, replaceState: vi.fn() };
    captureResumeCodeFromUrl({ href: LINK }, history);
    renderWithQueries(
        <MemoryRouter initialEntries={['/r/ABCD']}>
            <Routes>
                <Route path="/" element={<p>Home</p>} />
                <Route path="/r/:code" element={<RoomRoute />} />
            </Routes>
        </MemoryRouter>,
    );
    return history;
}

const roomWasTried = () => screen.findByRole('heading', { name: 'No room here' });

describe('opening the link from another device', () => {
    it('becomes the guest who made the code before entering the room, and drops the code from the address bar', async () => {
        const redeemed = vi.fn(becomeAna);
        answers['POST /api/identity/resume'] = redeemed;
        const history = openLink();
        expect(history.replaceState).toHaveBeenCalledWith(null, '', '/r/ABCD');

        await roomWasTried();
        expect(redeemed).toHaveBeenCalledExactlyOnceWith({ code: 'ana.secret' });
        expect(requests.filter((request) => request !== 'GET /api/games')).toEqual([
            'GET /api/identity',
            'POST /api/identity/resume',
            'GET /api/identity',
            'POST /api/rooms/join',
        ]);
    });

    it('asks a device that is another guest first; cancelling keeps them and leaves the code unspent', async () => {
        guest = BOB;
        openLink();

        await screen.findByRole('dialog', { name: 'Replace Bob on this device?' });
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        await screen.findByText('Home');
        expect(requests).toEqual(['GET /api/identity']);
        expect(guest).toBe(BOB);
    });

    it('replaces the other guest once told to', async () => {
        guest = BOB;
        openLink();

        fireEvent.click(await screen.findByRole('button', { name: 'Replace' }));

        await roomWasTried();
        expect(guest).toBe(ANA);
    });

    it('goes straight in on a device that is that guest already, even with a used code', async () => {
        guest = ANA;
        openLink();

        await roomWasTried();
        expect(wasSent('POST /api/identity/resume')).toBe(false);
    });

    it('says so when the code is no good, instead of asking for a name', async () => {
        answers['POST /api/identity/resume'] = () => refuse(404, 'not_found', EXPIRED);
        openLink();

        await screen.findByText(EXPIRED);
        expect(screen.queryByLabelText('Your name')).toBeNull();
        expect(wasSent('POST /api/rooms/join')).toBe(false);

        fireEvent.click(screen.getByRole('button', { name: 'Go to start' }));
        await screen.findByText('Home');
    });
});

// --- The match screen -----------------------------------------------------------------

function openSheet() {
    const room = { id: 'room-1', code: 'ABCD', gameId: 'playskip', hostPlayerId: 'ana', members: [], match: null };
    renderWithQueries(<MatchScreen room={room} match={null} me="ana" onLeave={vi.fn()} onPlayedThrough={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue on another device' }));
}

const findQrCode = () => screen.findByRole('img', { name: 'QR code to continue on another device' });
const dotsOf = (element) => element.querySelector('.qr-card__dots').getAttribute('d');

describe('the match screen\'s "Continue on another device"', () => {
    it('shows a QR code of the room\'s public link with a new one-time code', async () => {
        openSheet();

        const shown = dotsOf(await findQrCode());
        const { container } = render(<QrCode value={LINK} />);
        expect(shown).toBe(dotsOf(container));
        expect(screen.getByText(/plays as you/)).toBeInTheDocument();
    });

    it('offers another try when no code could be made', async () => {
        const working = answers['POST /api/identity/resume-code'];
        answers['POST /api/identity/resume-code'] = () => refuse(429, 'rate_limited', 'Too many requests');
        openSheet();

        expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests');

        answers['POST /api/identity/resume-code'] = working;
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await findQrCode();
    });
});
