// JSDoc types for what crosses the wire between the Play server and the web client. This file
// exports nothing at runtime; import the types with `@typedef {import('@play/protocol/...')}` or
// read them here.

/**
 * The caller, as GET/POST /api/identity return it.
 * @typedef {Object} IdentityView
 * @property {string} playerId        the guest player's id (a UUID; not a seat number)
 * @property {string} displayName
 * @property {boolean} isServerHost   holds the launcher's host token: may create rooms and act as
 *                                    host in any room
 */

/**
 * A game the server hosts, as GET /api/games lists it.
 * @typedef {Object} GameSummary
 * @property {string} id
 * @property {string} name
 * @property {number|string} version
 * @property {number} minPlayers
 * @property {number} maxPlayers
 * @property {Object} defaultOptions
 */

/**
 * Options a player saved for one game.
 * @typedef {Object} PresetView
 * @property {string} id
 * @property {string} name      unique among the player's presets for the game
 * @property {Object} options   some or all of the game's options
 */

/**
 * One member of a room.
 * @typedef {Object} MemberView
 * @property {string} playerId
 * @property {string} displayName
 * @property {number} seat         a whole number from 1; the player's id inside a match
 * @property {'host'|'player'} role
 * @property {boolean} ready
 * @property {boolean} online      has a live socket subscribed to the room
 * @property {boolean} voiceMuted  the host muted their voice for the whole room (a host mute)
 */

/**
 * The room's voice chat.
 * @typedef {Object} VoiceView
 * @property {boolean|null} enabled   the host's choice; null follows the game's default
 * @property {{playerId: string, sessionId: string}[]} participants   who is in voice now, one
 *                                    session per player
 */

/**
 * One ICE server for WebRTC (GET /api/voice/ice-servers answers { iceServers }).
 * @typedef {Object} IceServerView
 * @property {string[]} urls          stun:, stuns:, turn: or turns: URLs
 * @property {string} [username]      TURN only
 * @property {string} [credential]    TURN only; short-lived when the server has a TURN secret
 */

/**
 * The room's current or last match, as the room shows it.
 * @typedef {Object} MatchSummary
 * @property {string} id
 * @property {string} gameId
 * @property {'active'|'finished'|'abandoned'} status
 * @property {{seat: number, playerId: string}[]} seats
 * @property {null|{winners: number[], scores?: Object<string, number>}} outcome   winners are seats
 */

/**
 * A room as its members see it (the `room` message and GET /api/rooms/:roomId).
 * @typedef {Object} RoomView
 * @property {string} id
 * @property {string} code            the join code; only members ever see it
 * @property {'lobby'|'playing'|'finished'|'closed'} status
 * @property {string} gameId
 * @property {Object} options         the game's options, defaults merged in
 * @property {string} hostPlayerId
 * @property {number} version         goes up by one on every change
 * @property {MemberView[]} members   in seat order
 * @property {MatchSummary|null} match
 * @property {VoiceView} voice
 */

/**
 * A match as one seat sees it (the `match` message and GET /api/rooms/:roomId/match).
 * @typedef {Object} MatchUpdate
 * @property {string} matchId
 * @property {string} gameId
 * @property {number} seat            the viewer's player id in the match
 * @property {Object[]} events        the events of the command that caused this update, redacted
 *                                    for this seat; empty in a snapshot
 * @property {Object} view            definition.view(state, seat)
 * @property {string[]} legalActions  command types this seat may send now
 * @property {Object[]} [legalMoves]  the moves this seat may make now, one entry per move; only
 *                                    present when the game provides legalMoves
 * @property {null|Object} outcome
 * @property {number} commandCount    accepted commands so far
 */

/**
 * What GET /api/config answers: settings the web client reads before anything else.
 * @typedef {Object} ServerConfigView
 * @property {string|null} publicUrl   the origin players reach the server on (the launcher's
 *                                     tunnel, e.g. "https://x.trycloudflare.com"); null when
 *                                     unknown, so the client uses its own location.origin
 * @property {boolean} allowGuestRooms whether guests may create rooms (else only the server host)
 */

/**
 * One room in GET /api/host/rooms (the launcher's Rooms panel).
 * @typedef {Object} HostRoomSummary
 * @property {string} id
 * @property {string} code
 * @property {string} gameId
 * @property {string} gameName        the game's display name (its id when the game is gone)
 * @property {'lobby'|'playing'|'finished'} status
 * @property {number} players         members in the room
 * @property {number} online          members with a live socket on the room
 * @property {{playerId: string, displayName: string, online: boolean}[]} members   in seat order
 * @property {null|'active'|'finished'|'abandoned'} matchStatus   the latest match's; null before one
 */

/**
 * An error body, over HTTP and in realtime `result`/`error` messages.
 * @typedef {Object} ErrorBody
 * @property {string} code            one of ERROR_CODE
 * @property {string} message         a sentence for people
 * @property {{code: string, message: string}} [gameError]   the game's refusal, for COMMAND_REFUSED
 * @property {{seat: number, displayName: string}[]} [awaySeats]   the seats the caller could take,
 *                                    when a join is refused because a match is on or just ended
 */

export {};
