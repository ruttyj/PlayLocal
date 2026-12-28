// Plays a match by tapping: whoever the server offers moves to makes one through their table
// (the game's driver picks it from legalMoves), until the match ends or a move budget runs out.
import { waitUntil } from './Player.js';

const MOVE_TIMEOUT_MS = 20_000;

function isFinished(players) {
    return players.some((player) => player.room?.status === 'finished');
}

/** Whether the player has a move to play. One who has just discarded in PlaySkip can only ask for the card back. */
export function hasMoveToPlay(player) {
    return player.legalMoves.some((move) => move.command.type !== 'askUndo');
}

function playerToMove(players) {
    return players.find(hasMoveToPlay) ?? null;
}

/**
 * players: every seat (Player); driver: { playOneMove(player, players) } for the game.
 * maxMoves: stop after this many moves even if the match is on (Infinity for no cap).
 * Returns { finished, moves }: whether the match ended, and how many moves were made.
 */
export async function autoplay(players, driver, { maxMoves = Infinity } = {}) {
    let moves = 0;
    while (moves < maxMoves) {
        const next = await waitUntil(() => {
            if (isFinished(players)) {
                return { finished: true };
            }
            const player = playerToMove(players);
            return player ? { player } : null;
        }, { timeout: MOVE_TIMEOUT_MS, message: 'someone to have a move, or the match to end' });

        if (next.finished) {
            return { finished: true, moves };
        }

        await makeMove(next.player, driver, players);
        moves += 1;
    }
    return { finished: isFinished(players), moves };
}

// One move, then wait until the mover's socket has heard it land (or the match has ended).
async function makeMove(player, driver, players) {
    const before = player.match.commandCount;
    const move = await driver.playOneMove(player, players);
    await waitUntil(
        () => isFinished(players) || (player.match && player.match.commandCount > before),
        { timeout: MOVE_TIMEOUT_MS, message: `${player.name}'s ${move.command.type} to land` },
    );
}
