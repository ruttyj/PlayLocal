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
 * One member of a room.
 * @typedef {Object} MemberView
 * @property {string} playerId
 * @property {string} displayName
 * @property {number} seat         a whole number from 1; the player's id inside a match
 * @property {'host'|'player'} role
 * @property {boolean} ready
 * @property {boolean} online      has a live socket subscribed to the room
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
 * @property {null|Object} outcome
 * @property {number} commandCount    accepted commands so far
 */

/**
 * An error body, over HTTP and in realtime `result`/`error` messages.
 * @typedef {Object} ErrorBody
 * @property {string} code            one of ERROR_CODE
 * @property {string} message         a sentence for people
 * @property {{code: string, message: string}} [gameError]   the game's refusal, for COMMAND_REFUSED
 */

export {};
