// How the Rooms panel words a room (RoomSummary from src/main/roomWatcher.js) and a player's
// way-back link. Pure.

/** @typedef {import('../main/roomWatcher.js').RoomSummary} RoomSummary */
/** @typedef {import('../main/roomWatcher.js').RoomPlayer} RoomPlayer */

/**
 * A one-time link that opens a room as one of its players (HostingSession.createResumeLink).
 * @typedef {object} ResumeLink
 * @property {string} url
 * @property {string | null} tunnelUrl  the share link it was made on; null when there was none
 * @property {number} lifetimeMs
 * @property {number} expiresAt         in ms
 */

const MINUTE_MS = 60 * 1000;

const STATUS_LABELS = {
    lobby: 'In the lobby',
    playing: 'Playing',
    finished: 'Showing results',
};

/**
 * A room code in two groups for reading aloud: "ABCDEFGH" -> "ABCD-EFGH". Codes of other lengths
 * are shown as they are.
 * @param {string} code
 */
export function formatRoomCode(code) {
    if (code.length !== 8) {
        return code;
    }
    return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * @param {number} count
 * @param {string} singular
 */
function plural(count, singular) {
    if (count === 1) {
        return `1 ${singular}`;
    }
    return `${count} ${singular}s`;
}

/**
 * The lines one room shows, e.g. { title: 'PlayDeal', code: 'ABCD-EFGH',
 * status: 'Playing', players: '3 players, 2 online' }.
 * @param {RoomSummary} room
 */
export function describeRoom(room) {
    return {
        title: room.gameName,
        code: formatRoomCode(room.code),
        status: STATUS_LABELS[room.status] ?? room.status,
        players: `${plural(room.players, 'player')}, ${room.online} online`,
    };
}

/**
 * Totals for the panel header, e.g. "2 rooms, 5 players".
 * @param {RoomSummary[]} rooms
 */
export function describeTotals(rooms) {
    let players = 0;
    for (const room of rooms) {
        players += room.players;
    }
    return `${plural(rooms.length, 'room')}, ${plural(players, 'player')}`;
}

/**
 * Whether there is a link and it still leads here: the address is part of it, and a restarted
 * tunnel comes up on a new one.
 * @param {ResumeLink | null} link
 * @param {string | null} tunnelUrl  the live share link, null while there is none
 */
export function isLinkCurrent(link, tunnelUrl) {
    return link !== null && link.tunnelUrl === tunnelUrl;
}

/**
 * What the host should know before passing a player's link on.
 * @param {ResumeLink} link
 * @param {string} name  the player's
 */
export function describeResumeLink(link, name) {
    const minutes = plural(link.lifetimeMs / MINUTE_MS, 'minute');
    const until = new Date(link.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const sentences = [
        `Works once, for ${minutes}, until ${until}.`,
        `Whoever opens it plays as ${name}, and ${name} is signed out everywhere else.`,
    ];
    if (link.tunnelUrl === null) {
        sentences.push('There is no share link right now, so it only opens on this computer.');
    }
    return sentences.join(' ');
}
