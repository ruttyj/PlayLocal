// The names and limits the Play server and web client share. Everything here is plain data so
// both sides can import it without pulling in anything else.

// --- Paths --------------------------------------------------------------

export const API_PREFIX = '/api';

// The WebSocket endpoint. The client connects to ws(s)://<location.host> + REALTIME_PATH, so it
// works the same through the tunnel.
export const REALTIME_PATH = '/api/realtime';

// The cookies the server sets. Both are httpOnly: the client never reads them.
export const IDENTITY_COOKIE = 'play_id';
export const HOST_COOKIE = 'play_host';

// The query parameter the launcher's "open my seat" link carries the host token in
// (http://localhost:<port>/?hostToken=...). The web client exchanges it for the host cookie
// through POST /api/identity/host (or POST /api/identity when it has no name yet).
export const HOST_TOKEN_PARAM = 'hostToken';

// --- Limits -------------------------------------------------------------

export const LIMITS = Object.freeze({
    // A display name, after trimming.
    DISPLAY_NAME_MIN: 1,
    DISPLAY_NAME_MAX: 24,
    // Room codes are characters from ROOM_CODE_ALPHABET. The server host picks the length of new
    // codes (ROOM_CODE_LENGTH, default 4); any length in this range is accepted, so rooms made
    // before the setting changed keep working with their old codes.
    ROOM_CODE_MIN_LENGTH: 4,
    ROOM_CODE_MAX_LENGTH: 8,
    ROOM_CODE_DEFAULT_LENGTH: 4,
    // How long the one-time code that signs another device in as the same guest can be used.
    RESUME_CODE_LIFETIME_MS: 5 * 60 * 1000,
    // The same for a code the host makes for a player: longer, because that link travels by chat
    // instead of from one screen to the phone beside it.
    HOST_RESUME_CODE_LIFETIME_MS: 30 * 60 * 1000,
    // How long a player must be offline before another device can take their seat in a match.
    // Longer than a page refresh, but a player who loses their connection for longer can lose the seat.
    SEAT_FREE_AFTER_MS: 5 * 1000,
    // The most players one room holds (the game's maxPlayers is checked when starting).
    ROOM_MAX_MEMBERS: 8,
    // The largest WebSocket message the server reads, in bytes.
    MAX_MESSAGE_BYTES: 16 * 1024,
    // The largest HTTP JSON body the server reads.
    MAX_HTTP_BODY_BYTES: 16 * 1024,
    // A game command as JSON text, in bytes.
    MAX_COMMAND_BYTES: 4 * 1024,
    // How deeply a game command's fields may nest.
    MAX_COMMAND_DEPTH: 6,
    // A command or action type name.
    MAX_TYPE_LENGTH: 64,
    // A requestId the client attaches so it can match the reply.
    MAX_REQUEST_ID_LENGTH: 64,
    // The largest number (either sign) a room's game options may hold; each must be whole.
    MAX_OPTION_NUMBER: 1_000_000,
    // Open rooms one guest may host at once. Anyone who can reach the server may host a room, so
    // this stops one visitor filling it with empty rooms; the server host has no cap.
    MAX_ROOMS_HOSTED_PER_GUEST: 3,
    // The name of a player's saved game options, after trimming, and how many they may keep per game.
    PRESET_NAME_MAX: 30,
    MAX_PRESETS_PER_GAME: 20,
    // A voice signal's session description (SDP), in characters. ICE candidates travel inside
    // it (no trickle ICE), so it holds every candidate the phone gathered.
    MAX_VOICE_SDP_LENGTH: 12 * 1024,
});

// No 0/O or 1/I/L, so a code read aloud or off a phone is typed right.
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// --- Rooms and matches --------------------------------------------------

export const ROOM_STATUS = Object.freeze({
    // Players gather, pick a game and options, and get ready.
    LOBBY: 'lobby',
    // A match is on.
    PLAYING: 'playing',
    // The last match ended; its results are showing until a rematch or the return to the lobby.
    FINISHED: 'finished',
    // Nobody can use the room any more (everyone left, or the stale-room sweep closed it).
    CLOSED: 'closed',
});

export const MATCH_STATUS = Object.freeze({
    ACTIVE: 'active',
    FINISHED: 'finished',
    // Ended early: a player left or was kicked, the host returned to the lobby, the room closed,
    // or the match could not be rebuilt after a restart.
    ABANDONED: 'abandoned',
});

export const MEMBER_ROLE = Object.freeze({
    HOST: 'host',
    PLAYER: 'player',
});

// The room actions, run through POST /api/rooms/:roomId/actions/:name or the realtime `action`
// message. `create`, `join` and `takeSeat` have their own HTTP routes because the caller has no
// room yet.
export const ROOM_ACTION = Object.freeze({
    CREATE: 'create',
    JOIN: 'join',
    // body { code, seat }: puts the caller in the seat of a player who is away from a match.
    TAKE_SEAT: 'takeSeat',
    LEAVE: 'leave',
    KICK: 'kick',
    SET_GAME: 'setGame',
    SET_OPTIONS: 'setOptions',
    READY: 'ready',
    START: 'start',
    REMATCH: 'rematch',
    RETURN_TO_LOBBY: 'returnToLobby',
    // Sends one game command to the room's match: body { command }.
    COMMAND: 'command',
    // Host only. body { enabled: true | false | null }: turns voice chat on or off for the room;
    // null goes back to the game's own default (the web plugin's `voice` flag).
    SET_VOICE: 'setVoice',
    // Host only. body { playerId }: silences a player's voice for the whole room (a host mute),
    // until the host unmutes them or they leave the room.
    VOICE_MUTE: 'voiceMute',
    // Host only. body { playerId }
    VOICE_UNMUTE: 'voiceUnmute',
});

// --- Realtime messages --------------------------------------------------

export const CLIENT_MESSAGE = Object.freeze({
    PING: 'ping',
    // { roomId, epoch?, lastSeq? }: start hearing a room. With the epoch and seq the client last
    // saw, the server answers `resync` when the client missed anything.
    SUBSCRIBE: 'subscribe',
    // { roomId }
    UNSUBSCRIBE: 'unsubscribe',
    // { requestId, roomId, name, body? }: a room action, answered by `result`.
    ACTION: 'action',
    // { requestId, roomId, command }: a game command, answered by `result`.
    COMMAND: 'command',
    // { requestId, roomId }: joins the room's voice chat from this socket, answered by `result`
    // with { sessionId }. Joining again (another tab, a reconnect) replaces the old session.
    VOICE_JOIN: 'voiceJoin',
    // { roomId }: leaves the room's voice chat.
    VOICE_LEAVE: 'voiceLeave',
    // { roomId, to, signal }: a WebRTC signal for the voice session `to` in the same room.
    // signal is { kind: 'offer' | 'answer', sdp }.
    VOICE_SIGNAL: 'voiceSignal',
});

export const SERVER_MESSAGE = Object.freeze({
    PONG: 'pong',
    // { epoch, playerId }: sent once the socket is open.
    WELCOME: 'welcome',
    // { roomId, epoch, seq }: the socket now hears the room; a `room` (and `match`) follow.
    SUBSCRIBED: 'subscribed',
    // { roomId }: the socket's position was stale; drop local state and use the snapshot that follows.
    RESYNC: 'resync',
    // { roomId, epoch, seq, room }: the room as it is now (RoomView).
    ROOM: 'room',
    // { roomId, epoch, seq, match }: the match as one seat sees it (MatchUpdate).
    MATCH: 'match',
    // { roomId }: the socket no longer hears the room (kicked, left, room closed).
    REMOVED: 'removed',
    // { requestId, ok, body? , error? }: the answer to an `action` or `command`.
    RESULT: 'result',
    // { code, message, requestId? }: a message the server could not take.
    ERROR: 'error',
    // { roomId, from, fromPlayerId, signal }: a voice signal from session `from`. The server
    // stamps `from` and `fromPlayerId`, so a client can't pose as someone else.
    VOICE_SIGNAL: 'voiceSignal',
});

// --- Error codes --------------------------------------------------------

// What the server answers with, in `error.code` (HTTP bodies and realtime messages). A refused
// game command is COMMAND_REFUSED, with the game's own code in `gameError.code`.
export const ERROR_CODE = Object.freeze({
    BAD_REQUEST: 'bad_request',
    PAYLOAD_TOO_LARGE: 'payload_too_large',
    RATE_LIMITED: 'rate_limited',
    NOT_FOUND: 'not_found',
    UNAUTHENTICATED: 'unauthenticated',
    NOT_SERVER_HOST: 'not_server_host',
    // A browser WebSocket from a page on another site (neither this host nor the public URL).
    FORBIDDEN_ORIGIN: 'forbidden_origin',
    NOT_MEMBER: 'not_member',
    NOT_HOST: 'not_host',
    ROOM_NOT_FOUND: 'room_not_found',
    ROOM_FULL: 'room_full',
    TOO_MANY_ROOMS: 'too_many_rooms',
    WRONG_STATUS: 'wrong_status',
    // The seat's player is connected, or went away too recently to be sure they're gone.
    SEAT_IN_USE: 'seat_in_use',
    // The caller had a seat in this room's match, and another device has taken it over.
    SEAT_MOVED: 'seat_moved',
    PLAYER_NOT_FOUND: 'player_not_found',
    UNKNOWN_ACTION: 'unknown_action',
    UNKNOWN_GAME: 'unknown_game',
    BAD_OPTIONS: 'bad_options',
    TOO_MANY_PRESETS: 'too_many_presets',
    PRESET_NAME_TAKEN: 'preset_name_taken',
    WRONG_PLAYER_COUNT: 'wrong_player_count',
    NOT_READY: 'not_ready',
    NO_ACTIVE_MATCH: 'no_active_match',
    COMMAND_REFUSED: 'command_refused',
    // Voice chat is off for this room.
    VOICE_OFF: 'voice_off',
    INTERNAL: 'internal',
});
