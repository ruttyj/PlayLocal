import { climb } from '@play/game-example';
import { playCount } from '@play/game-playcount';
import { playDeal } from '@play/game-playdeal';
import { playFlip } from '@play/game-playflip';

// Every game the server hosts. Adding a game is one import and one line in this list (plus the
// package in apps/server/package.json). The first one is what a new room starts with.
// Climb is the core's example game; the server tests play it because it is short.
export const REGISTERED_GAMES = [
    playDeal,
    playCount,
    playFlip,
    climb,
];
