import { climb } from '@play/game-example';
import { playSkip } from '@play/game-playskip';
import { playDeal } from '@play/game-playdeal';
import { playFlip } from '@play/game-playflip';

// Every game the server hosts. Adding a game is one import and one line in this list (plus the
// package in apps/server/package.json). The first one is what a new room starts with.
export const REGISTERED_GAMES = [
    playFlip,
    playSkip,
    playDeal,
];

// Games hosted only when SHOW_EXAMPLE_GAMES is on: Climb is the core's example game, which the
// server tests play because its matches are short. Players never see it otherwise.
export const EXAMPLE_GAMES = [
    climb,
];

/** The games to host: the registered ones, then the example ones when `showExampleGames`. */
export function gamesToHost({ showExampleGames }) {
    if (showExampleGames) {
        return [...REGISTERED_GAMES, ...EXAMPLE_GAMES];
    }
    return REGISTERED_GAMES;
}
