// The game table plugins, by gameId. The lobby needs each game's words (pitch, summary, option
// labels) at once, so those are plain data here; the drawn parts ({ Table, RulesSheet,
// Thumbnail }) load lazily from `load()` the first time a game is shown.
//
// A plugin module exports:
//   Table({ match, room, players, me, sendCommand, readOnly, onPlayedThrough? })   the live table;
//       a table that plays events back over time calls onPlayedThrough(match.commandCount) once
//       it has caught up with an update (ui-kit usePlaybackQueue does), so the results wait
//       for the final moment. A table that never calls it is held for a short cap instead.
//   RulesSheet({ open, onOpenChange })                           the rules, as a ui-kit Sheet
//   Thumbnail()                                                  the game's picture, drawn from cards
//   OptionsEditor({ gameId, options, defaultOptions, onChange(changes) -> Promise })   only with
//       `hasOptionsEditor: true`: the host's editor for the options the generated form leaves
//       out, which are objects and options with a `describe` hint (lobbyLogic.js optionFields).
//       The promise resolves once the room has answered
//
// `cues` (optional) are the game's rows for the F2 cue table, merged over the shell's
// SHELL_CUES when the shell plays each update's cues, so a game can give its events their own
// sounds. They are here rather than in the lazy module because the first update's cues play
// before the table has loaded; a cues module only holds sound URLs, not the sounds themselves.
//
// `voice: true` turns voice chat on by default while the room has this game picked (the host
// can still switch it either way in the lobby). It needs nothing from the game itself: the shell
// owns voice chat, and a table may show who's talking with useVoice() (src/voice).
//
// Games the server hosts but that aren't listed here (the core's example game, climb) are left
// out of the picker.

import { PLAYDEAL_EVENT_CUES } from './playdeal/cues.js';
import { PLAYSKIP_EVENT_CUES } from './playskip/cues.js';
import { describeDeck, describeSpecialCards } from './playskip/decks.js';

export const GAME_PLUGINS = {
    playflip: {
        id: 'playflip',
        name: 'PlayFlip',
        length: 'about 15 min',
        pitch: 'Hit or stay; a repeat number busts you.',
        summary: 'Flip cards to score, stop before a repeat number busts you, and race to the target.',
        // Every flip is a moment worth hearing the table react to.
        voice: true,
        options: {
            targetScore: { label: 'Target score', min: 50, max: 500, step: 50 },
            luckySevenBonus: { label: 'Seven-card bonus', min: 0, max: 50, step: 5 },
        },
        load: () => import('./playflip/index.jsx'),
    },
    playskip: {
        id: 'playskip',
        name: 'PlaySkip',
        length: 'about 25 min',
        pitch: 'Build piles 1 to 12; empty your stock first.',
        summary: 'Play cards onto shared piles counting 1 to 12. Whoever empties their stock pile first wins.',
        options: {
            stockSize: { label: 'Stock size', min: 5, max: 100, step: 5, nullLabel: 'Auto' },
            handSize: { label: 'Cards in hand', min: 1, max: 10 },
            discardPiles: { label: 'Discard piles', min: 1, max: 6 },
            // Whether the special cards are on follows from the deck, so the deck gallery sets both.
            stepCards: { label: 'Special cards', describe: describeSpecialCards },
            deck: { label: 'Deck', describe: describeDeck },
        },
        hasOptionsEditor: true,
        cues: PLAYSKIP_EVENT_CUES,
        load: () => import('./playskip/index.jsx'),
    },
    playdeal: {
        id: 'playdeal',
        name: 'PlayDeal',
        length: 'about 20 min',
        pitch: 'Collect districts, charge rent, steal sets.',
        summary: 'Bank money, charge rent and be first to complete three districts of Port Merrow.',
        options: {
            deck: { label: 'Deck', choices: ['standard'] },
            startingHandSize: { label: 'Starting hand', min: 1, max: 10 },
            cardsDrawnPerTurn: { label: 'Draw per turn', min: 1, max: 5 },
            cardsDrawnWithEmptyHand: { label: 'Draw with empty hand', min: 1, max: 10 },
            actionsPerTurn: { label: 'Plays per turn', min: 1, max: 6 },
            maxHandSize: { label: 'Hand limit', min: 1, max: 15 },
            setsToWin: { label: 'Sets to win', min: 1, max: 6 },
        },
        cues: PLAYDEAL_EVENT_CUES,
        load: () => import('./playdeal/index.jsx'),
    },
};

/** The plugin for a game id, or null for a game the client has no table for. */
export function gamePluginFor(gameId) {
    return GAME_PLUGINS[gameId] ?? null;
}

/**
 * The server's games (GameSummary[]) that have a plugin, in the server's order, each joined
 * with its plugin: [{ ...summary, plugin }].
 */
export function pickableGames(serverGames) {
    const pickable = [];
    for (const summary of serverGames ?? []) {
        const plugin = gamePluginFor(summary.id);
        if (plugin) {
            pickable.push({ ...summary, plugin });
        }
    }
    return pickable;
}

/** '2–5 players' */
export function playerRange(summary) {
    if (!summary) {
        return '';
    }
    if (summary.minPlayers === summary.maxPlayers) {
        return `${summary.minPlayers} players`;
    }
    return `${summary.minPlayers}–${summary.maxPlayers} players`;
}
