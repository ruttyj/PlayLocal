// How the Rooms panel words a room (RoomSummary from src/main/roomWatcher.js). Pure.

/** @typedef {import('../main/roomWatcher.js').RoomSummary} RoomSummary */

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
