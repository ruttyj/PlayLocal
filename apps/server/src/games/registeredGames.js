import { climb } from '@play/game-example';
import { playDeal } from '@play/game-playdeal';

// Every game the server hosts. Adding a game is one import and one line in this list (plus the
// package in apps/server/package.json). The first one is what a new room starts with.
export const REGISTERED_GAMES = [
    playDeal,
    climb,
];
