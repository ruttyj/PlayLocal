// Turning a match outcome into the results screen's ranking (B3). Outcomes name seats (a match's
// player ids); the room's match summary maps seats to playerIds, and members give the names.
import { seatColor } from '@play/ui-kit';

/**
 * The players of a finished match, best first: [{ seat, playerId, name, color, score, isWinner,
 * position }]. Winners come first, then by score (highest first) when the game gives scores,
 * then by seat. Equal players share a position.
 *   outcome  { winners: seat[], scores?: { [seat]: number } }
 *   seats    [{ seat, playerId }] from room.match.seats
 *   members  room.members (a player who has left shows as 'Left the room')
 */
export function rankPlayers(outcome, seats, members) {
    const winners = new Set(outcome?.winners ?? []);
    const scores = outcome?.scores ?? null;

    const players = [];
    for (const { seat, playerId } of seats ?? []) {
        const member = members.find((candidate) => candidate.playerId === playerId);
        const score = scores ? scores[seat] ?? scores[String(seat)] ?? null : null;
        players.push({
            seat,
            playerId,
            name: member?.displayName ?? 'Left the room',
            color: seatColor(member?.seat ?? seat),
            score,
            isWinner: winners.has(seat),
        });
    }

    players.sort(compareRanked);
    assignPositions(players);
    return players;
}

function compareRanked(a, b) {
    if (a.isWinner !== b.isWinner) {
        return a.isWinner ? -1 : 1;
    }
    const scoreA = a.score ?? -Infinity;
    const scoreB = b.score ?? -Infinity;
    if (scoreA !== scoreB) {
        return scoreB - scoreA;
    }
    return a.seat - b.seat;
}

function assignPositions(players) {
    let position = 0;
    let previous = null;
    for (let index = 0; index < players.length; index += 1) {
        const player = players[index];
        const isTied = previous !== null
            && previous.isWinner === player.isWinner
            && previous.score === player.score;
        if (!isTied) {
            position = index + 1;
        }
        player.position = position;
        previous = player;
    }
}

/** 'Mia wins', 'Mia and Jo win', 'You win', or 'No winner'. */
export function winnerHeadline(ranking, me) {
    const winners = ranking.filter((player) => player.isWinner);
    if (winners.length === 0) {
        return 'No winner';
    }
    if (winners.length === 1) {
        if (winners[0].playerId === me) {
            return 'You win';
        }
        return `${winners[0].name} wins`;
    }

    const names = winners.map((player) => (player.playerId === me ? 'You' : player.name));
    const last = names.pop();
    return `${names.join(', ')} and ${last} win`;
}
