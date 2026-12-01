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
