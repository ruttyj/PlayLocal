// The REST side of the client, as TanStack Query hooks. Live room and match state come over the
// socket (realtime/roomStore.js); these cover who you are, what games exist and the server's
// public settings.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LIMITS } from '@play/protocol';
import { ApiError, api } from './http.js';

export const queryKeys = {
    identity: ['identity'],
    games: ['games'],
    config: ['config'],
    rooms: ['rooms'],
    presets: (gameId) => ['presets', gameId],
};

// --- Identity -------------------------------------------------------------

/** The caller (IdentityView), or null when they haven't chosen a name yet. */
async function fetchIdentity() {
    try {
        return await api.get('/api/identity');
    } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
            return null;
        }
        throw error;
    }
}

export function useIdentity({ refetchInterval = false } = {}) {
    return useQuery({ queryKey: queryKeys.identity, queryFn: fetchIdentity, staleTime: Infinity, refetchInterval });
}

/**
 * Chooses or changes the caller's name: { displayName, hostToken? }. A host token also makes them
 * the server host. Updates the cached identity on success.
 */
export function useSaveIdentity() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (body) => api.post('/api/identity', body),
        onSuccess: (identity) => {
            queryClient.setQueryData(queryKeys.identity, identity);
            queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
        },
    });
}

/** Trades a host token for the host cookie, for a caller who already has a name. */
export async function claimHost(hostToken) {
    return api.post('/api/identity/host', { hostToken });
}

/**
 * A one-time code for continuing as the caller on another device. Every mount makes a new one, and
 * it is made again long before it runs out, so the one on screen never expires.
 */
export function useResumeCode() {
    return useQuery({
        queryKey: ['resumeCode'],
        queryFn: async () => (await api.post('/api/identity/resume-code')).code,
        gcTime: 0,
        refetchInterval: LIMITS.RESUME_CODE_LIFETIME_MS / 2,
        refetchIntervalInBackground: true,
    });
}

/** Trades a resume code for the identity cookie of the guest it is for. */
export async function redeemResumeCode(code) {
    return api.post('/api/identity/resume', { code });
}

// --- Games and config ------------------------------------------------------

export function useGames() {
    return useQuery({
        queryKey: queryKeys.games,
        queryFn: async () => (await api.get('/api/games')).games,
        staleTime: Infinity,
    });
}

/**
 * The server's public settings ({ publicUrl, allowGuestRooms } from GET /api/config), or {} on a
 * server without the route: the invite link then falls back to this page's origin. publicUrl
 * changes when the tunnel restarts, so it is re-read whenever an invite is shown (refetch()).
 */
export function useServerConfig() {
    return useQuery({
        queryKey: queryKeys.config,
        queryFn: async () => {
            try {
                return (await api.get('/api/config')) ?? {};
            } catch {
                return {};
            }
        },
        staleTime: 0,
    });
}

// --- Presets ----------------------------------------------------------------

/** The caller's saved options for a game (PresetView[]), by name. */
export function usePresets(gameId) {
    return useQuery({
        queryKey: queryKeys.presets(gameId),
        queryFn: async () => (await api.get(`/api/presets/${gameId}`)).presets,
    });
}

// Every change answers with the presets as they are afterwards: { presets }. A refusal may come from
// a list that is out of date (a preset deleted on another device), so that is loaded again; showing
// it is up to the caller.
function usePresetChange(gameId, send) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: send,
        onSuccess: ({ presets }) => queryClient.setQueryData(queryKeys.presets(gameId), presets),
        onError: () => queryClient.invalidateQueries({ queryKey: queryKeys.presets(gameId) }),
    });
}

/** Saves a new preset: { name, options }. A name the player already uses is refused. */
export function useCreatePreset(gameId) {
    return usePresetChange(gameId, (preset) => api.post(`/api/presets/${gameId}`, preset));
}

/** Changes a preset: { id, name?, options? }; what is left out stays as it was. */
export function useUpdatePreset(gameId) {
    return usePresetChange(gameId, ({ id, ...changes }) => api.patch(`/api/presets/${gameId}/${id}`, changes));
}

/** Deletes the preset with this id. */
export function useDeletePreset(gameId) {
    return usePresetChange(gameId, (presetId) => api.delete(`/api/presets/${gameId}/${presetId}`));
}

// --- Rooms ------------------------------------------------------------------

/** The caller's open rooms (every open room for the server host). */
export function useMyRooms({ enabled }) {
    return useQuery({
        queryKey: queryKeys.rooms,
        queryFn: async () => (await api.get('/api/rooms')).rooms,
        enabled,
    });
}

export function useCreateRoom() {
    return useMutation({
        mutationFn: async (body) => (await api.post('/api/rooms', body)).room,
    });
}

/** Joins (or, for a member, re-enters) the room with this code; resolves to its RoomView. */
export async function joinRoomByCode(code) {
    return (await api.post('/api/rooms/join', { code })).room;
}

/** Puts the caller in the seat of a player who is away: { code, seat }; resolves to the RoomView. */
export function useTakeSeat() {
    return useMutation({
        mutationFn: async (body) => (await api.post('/api/rooms/take-seat', body)).room,
    });
}
