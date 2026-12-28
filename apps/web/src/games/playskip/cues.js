// PlaySkip's rows for the F2 cue table. The shell plays its own rows (turn start, card moved,
// refused, won/lost) for every update, with PLAYSKIP_EVENT_CUES over them (registry.js `cues`); the
// table plays PLAYSKIP_CUES.
import { SHELL_CUES, ownerOf } from '@play/ui-kit';
import { isUndoMove } from './events.js';
import { isMilestone } from './moments.js';

const PLAYER_ZONES = new Set(['hand', 'stock', 'discard']);

const isOnTurn = (viewerId, view) => view.turn.playerId === viewerId;
const isPlayOf = (viewerId, event) => ownerOf(event.from, PLAYER_ZONES) === viewerId;

export const PLAYSKIP_EVENT_CUES = {
    // The shell sends this whenever the viewer gets moves to make, and an answer to give is one.
    turnStarted: {
        who: 'self',
        haptic: (event, viewerId, view) => (isOnTurn(viewerId, view) ? SHELL_CUES.turnStarted.haptic : null),
        sound: (event, viewerId, view) => (isOnTurn(viewerId, view) ? SHELL_CUES.turnStarted.sound : null),
    },
    // A card taken back is not a card played, and the viewer's own sounded as they put it down
    // (hooks.js useCommandSender).
    cardMoved: {
        ...SHELL_CUES.cardMoved,
        sound: (event, viewerId) => (isUndoMove(event) || isPlayOf(viewerId, event) ? null : SHELL_CUES.cardMoved.sound),
    },
    // Somebody asks to take their last play or discard back: everyone else has an answer to give.
    undoAsked: {
        who: 'all',
        haptic: (event, viewerId) => (event.playerId === viewerId ? null : SHELL_CUES.requestOpened.haptic),
        sound: (event, viewerId) => (event.playerId === viewerId ? null : SHELL_CUES.requestOpened.sound),
    },
};

export const PLAYSKIP_CUES = {
    // A card added to a streak (the table's own event, hooks.js useStreak): bigger at a milestone,
    // and felt only by the player whose streak it is.
    stockStreak: {
        who: 'all',
        haptic: (event, viewerId) => (event.playerId === viewerId ? [30, 40, 60] : null),
        sound: (event) => (isMilestone(event) ? 'jackpot' : 'reveal'),
    },
    // A stock pile running low (the table's own event, hooks.js useLowStock): an alarm for the last
    // card, felt by everyone because the match may end on it.
    stockLow: {
        who: 'all',
        haptic: (event) => (event.count === 1 ? [60, 40, 60, 40, 120] : [40]),
        sound: (event) => (event.count === 1 ? 'alarm' : 'alert'),
    },
    // A pile reaching 12 and clearing is the game's big moment (F1/F2).
    buildPileCleared: { who: 'all', haptic: [80, 40, 120], sound: 'chime' },
    // A whole round with nobody able to draw or build: the match ends on stock counts.
    gameBlocked: { who: 'all', haptic: null, sound: 'soft' },
};
