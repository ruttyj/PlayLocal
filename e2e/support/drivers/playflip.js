// PlayFlip through its table: Hit or Stay on your turn; when a Lock In, Triple Draw or Lifeline
// asks who it goes to, tap that player's glowing line, then the confirm button.
import { expect } from '@playwright/test';

// Hit until the line holds this many number cards, then stay: enough to score, short of
// courting a bust every turn.
const STAY_AT_NUMBER_COUNT = 3;
const TAP_ATTEMPT_MS = 2_000;
const TAP_ATTEMPTS = 10;

function myRecord(match) {
    return match.view.players.find((record) => record.playerId === match.seat);
}

/** The move to make: a choice's first offered player, else Hit or Stay by the line's size. */
export function chooseMove(match) {
    const moves = match.legalMoves;
    const choice = moves.find((move) => move.command.type === 'chooseTarget');
    if (choice) {
        return choice;
    }

    const wantsToStay = myRecord(match).numberCount >= STAY_AT_NUMBER_COUNT;
    const type = wantsToStay ? 'stay' : 'hit';
    return moves.find((move) => move.command.type === type);
}

// --- Taps around the round summary ---------------------------------------------

// The sheet can also close or be replaced by the next round's while a tap is on its way, so a
// tap that can't land just means "look again".
async function closeRoundSummaries(page) {
    const nextRound = page.getByRole('button', { name: 'Next round', exact: true });
    for (let attempt = 0; attempt < TAP_ATTEMPTS; attempt += 1) {
        const isOpen = await nextRound.isVisible();
        if (!isOpen) {
            return;
        }

        try {
            await nextRound.tap({ timeout: TAP_ATTEMPT_MS });
        } catch {
            // Gone or moving: the next look decides.
        }
    }
}

/**
 * Taps `locator`, closing the round summary sheet first whenever it is up. The sheet opens after
 * a round's last card plays back, which can be just after a check finds it closed, so a tap that
 * can't reach its control is retried after another look for the sheet.
 */
async function tapPastSummaries(page, locator) {
    for (let attempt = 0; attempt < TAP_ATTEMPTS; attempt += 1) {
        await closeRoundSummaries(page);
        try {
            await locator.tap({ timeout: TAP_ATTEMPT_MS });
            return;
        } catch {
            // Covered or not drawn yet: look for the sheet again.
        }
    }
    await locator.tap();
}

// --- Moves -----------------------------------------------------------------------

/**
 * The pickable line for the move's target, a button named "<who>: <status>, ... . Pick" where
 * <who> is "You" on your own line and the player's name on anyone else's.
 */
function targetLine(chooser, targetPlayerId, players) {
    let who = 'You';
    if (targetPlayerId !== chooser.match.seat) {
        who = players.find((player) => player.seat === targetPlayerId).name;
    }
    return chooser.page.getByRole('button', { name: new RegExp(`^${who}: .*\\. Pick$`) });
}

async function chooseTarget(chooser, move, players) {
    const { page } = chooser;
    const line = targetLine(chooser, move.command.targetPlayerId, players);
    await tapPastSummaries(page, line);
    await expect(line).toHaveAttribute('aria-pressed', 'true');

    const prompt = page.getByRole('region', { name: /: pick a player$/ });
    await prompt.getByRole('button', { name: /^(Lock In|Triple Draw|Give Lifeline) / }).tap();
}

/** Makes one move for `player` by tapping; `players` lets a choice find its target by name. */
export async function playOneMove(player, players) {
    const move = chooseMove(player.match);
    const { page } = player;

    if (move.command.type === 'chooseTarget') {
        await chooseTarget(player, move, players);
    } else if (move.command.type === 'hit') {
        await tapPastSummaries(page, player.button('Hit'));
    } else {
        await tapPastSummaries(page, page.getByRole('button', { name: /^Stay/ }));
    }
    return move;
}
