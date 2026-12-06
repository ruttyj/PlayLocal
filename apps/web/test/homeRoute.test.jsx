// The home page's "Host a room": any guest may host when the server allows guest rooms, wherever
// they play from. A guest without a name is asked for one first, then the room is created.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = {
    identity: null,
    config: { allowGuestRooms: true },
};
const createRoom = vi.fn();
const saveIdentity = vi.fn();

vi.mock('@/api/queries.js', () => ({
    useIdentity: () => ({ isPending: false, data: state.identity }),
    useServerConfig: () => ({ data: state.config }),
    useMyRooms: () => ({ data: [] }),
    useCreateRoom: () => ({ isPending: false, mutateAsync: createRoom }),
    useSaveIdentity: () => ({ isPending: false, mutateAsync: saveIdentity }),
}));

const { HomeRoute } = await import('@/routes/HomeRoute.jsx');

function renderHome() {
    const queryClient = new QueryClient();
    render(
        <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={['/']}>
                <Routes>
                    <Route path="/" element={<HomeRoute />} />
                    <Route path="/r/:code" element={<p>In room</p>} />
                </Routes>
            </MemoryRouter>
        </QueryClientProvider>,
    );
}

beforeEach(() => {
    state.identity = null;
    state.config = { allowGuestRooms: true };
    createRoom.mockReset().mockResolvedValue({ code: 'K7Q4ABCD' });
    saveIdentity.mockReset().mockResolvedValue({ playerId: 'p1', displayName: 'Mia', isServerHost: false });
});

describe('HomeRoute hosting', () => {
    it('asks a guest without a name for one, then creates the room and opens it', async () => {
        renderHome();

        fireEvent.click(screen.getByRole('button', { name: 'Host a room' }));
        fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Mia' } });
        fireEvent.click(screen.getByRole('button', { name: 'Create room' }));

        await waitFor(() => expect(screen.getByText('In room')).toBeTruthy());
        expect(saveIdentity).toHaveBeenCalledWith({ displayName: 'Mia' });
        expect(createRoom).toHaveBeenCalledTimes(1);
    });

    it('capitalises each word of the name as it is typed, and saves it that way', async () => {
        renderHome();

        fireEvent.click(screen.getByRole('button', { name: 'Host a room' }));
        const field = screen.getByLabelText('Your name');
        fireEvent.change(field, { target: { value: 'mia de la cruz' } });
        expect(field).toHaveValue('Mia De La Cruz');
        fireEvent.click(screen.getByRole('button', { name: 'Create room' }));

        await waitFor(() => expect(saveIdentity).toHaveBeenCalledWith({ displayName: 'Mia De La Cruz' }));
    });

    it('creates the room straight away for a named guest', async () => {
        state.identity = { playerId: 'p1', displayName: 'Mia', isServerHost: false };
        renderHome();

        fireEvent.click(screen.getByRole('button', { name: 'Host a room' }));

        await waitFor(() => expect(screen.getByText('In room')).toBeTruthy());
        expect(saveIdentity).not.toHaveBeenCalled();
    });

    it('hides hosting from guests when the server turned guest rooms off', () => {
        state.identity = { playerId: 'p1', displayName: 'Mia', isServerHost: false };
        state.config = { allowGuestRooms: false };
        renderHome();

        expect(screen.queryByRole('button', { name: 'Host a room' })).toBeNull();
    });

    it('still offers hosting to the server host when guest rooms are off', () => {
        state.identity = { playerId: 'p1', displayName: 'Mia', isServerHost: true };
        state.config = { allowGuestRooms: false };
        renderHome();

        expect(screen.getByRole('button', { name: 'Host a room' })).toBeTruthy();
    });
});
