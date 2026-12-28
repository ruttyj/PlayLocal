// The players of a match as tables draw them: match seats joined with room members.
import { seatColor } from '@play/ui-kit';

/**
 * [{ seat, playerId, name, color, online, isMe }] in seat order, from room.match.seats (the
 * match's player ids) and room.members (names, presence). A player who has left keeps their
 * seat with the name 'Left the room'.
 */
export function matchPlayers(room, me) {
    const players = [];
    for (const { seat, playerId } of room.match?.seats ?? []) {
        const member = room.members.find((candidate) => candidate.playerId === playerId);
        players.push({
            seat,
            playerId,
            name: member?.displayName ?? 'Left the room',
            color: seatColor(member?.seat ?? seat),
            online: Boolean(member?.online),
            isMe: playerId === me,
        });
    }
    players.sort((a, b) => a.seat - b.seat);
    return players;
}

/**
 * What to tell the table about seats that another guest took over between two RoomViews of the same
 * match, one sentence each. Someone who came back on another device is a new guest with, usually,
 * the same name. `before` is undefined until the first room arrives.
 */
export function describeSeatChanges(before, after) {
    const isSameMatch = Boolean(before?.match) && before.match.id === after?.match?.id;
    if (!isSameMatch) {
        return [];
    }

    const playersBefore = matchPlayers(before);
    const sentences = [];
    for (const { seat, playerId, name } of matchPlayers(after)) {
        const former = playersBefore.find((player) => player.seat === seat);
        if (former.playerId === playerId) {
            continue;
        }
        const isBack = former.name === name;
        sentences.push(isBack ? `${name} is back in the game.` : `${name} took over ${former.name}'s seat.`);
    }
    return sentences;
}
