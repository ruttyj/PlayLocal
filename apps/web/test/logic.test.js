import { describe, expect, it } from 'vitest';
import { playSkip } from '@play/game-playskip';
import { formatOptionValue, humanise, inviteUrl, lobbyAction, optionFields, readyResetReason, roomTitle, stepValue } from '../src/lobby/lobbyLogic.js';
import { describeSeatChanges } from '../src/match/matchPlayers.js';
import { rankPlayers, winnerHeadline } from '../src/match/ranking.js';
import { gamePluginFor, pickableGames, playerRange } from '../src/games/registry.js';
import { moveLabel, turnPlayerOf } from '../src/games/placeholder/PlaceholderTable.jsx';
import { cleanRoomCode } from '../src/routes/HomeRoute.jsx';
import { capitalizeWords } from '../src/identity/displayName.js';

const member = (playerId, seat, extra = {}) => ({
    playerId,
    displayName: playerId.toUpperCase(),
    seat,
    role: seat === 1 ? 'host' : 'player',
    ready: false,
    online: true,
    ...extra,
});

const room = (members) => ({ id: 'r1', code: 'K7Q4ABCD', hostPlayerId: 'mia', members });
const game = { id: 'playdeal', name: 'PlayDeal', minPlayers: 2, maxPlayers: 5 };

describe('capitalizeWords', () => {
    it('capitalises the first letter of each word and leaves the rest as typed', () => {
        expect(capitalizeWords('mia')).toBe('Mia');
        expect(capitalizeWords("mary-jane o'brien")).toBe("Mary-Jane O'brien");
        expect(capitalizeWords('  jo  ann ')).toBe('  Jo  Ann ');
        expect(capitalizeWords('McKay DJ iPhone')).toBe('McKay DJ IPhone');
        expect(capitalizeWords('élodie')).toBe('Élodie');
        expect(capitalizeWords('')).toBe('');
    });

    it('keeps the length, leaving a letter whose capital is longer alone', () => {
        expect(capitalizeWords('ßa')).toBe('ßa');
    });
});

describe('lobbyAction', () => {
    it('asks the host for more players below the minimum', () => {
        expect(lobbyAction(room([member('mia', 1)]), 'mia', game)).toMatchObject({ label: 'Need 1 more player', action: null });
    });

    it('waits for the first unready player, counting the ready ones', () => {
        const action = lobbyAction(room([member('mia', 1), member('jo', 2, { ready: true }), member('raf', 3)]), 'mia', game);
        expect(action).toMatchObject({ label: 'Waiting for RAF', action: null, hint: '1 of 2 ready' });
    });

    it('lets the host start when everyone else is ready', () => {
        const action = lobbyAction(room([member('mia', 1), member('jo', 2, { ready: true })]), 'mia', game);
        expect(action).toEqual({ label: 'Start', action: 'start' });
    });

    it('refuses more players than the game takes', () => {
        const members = [member('mia', 1)];
        for (let seat = 2; seat <= 6; seat += 1) {
            members.push(member(`p${seat}`, seat, { ready: true }));
        }
        expect(lobbyAction(room(members), 'mia', game).action).toBeNull();
    });

    it('toggles ready for everyone else', () => {
        const members = [member('mia', 1), member('jo', 2)];
        expect(lobbyAction(room(members), 'jo', game)).toMatchObject({ label: 'Ready', action: 'ready', body: { ready: true } });
        members[1].ready = true;
        expect(lobbyAction(room(members), 'jo', game)).toMatchObject({ label: 'Not ready', body: { ready: false }, isReady: true });
    });

    it('marks only a ready player as ready', () => {
        const members = [member('mia', 1), member('jo', 2)];
        expect(lobbyAction(room(members), 'jo', game).isReady).toBe(false);
        expect(lobbyAction(room(members), 'mia', game).isReady).toBeUndefined();
    });
});

describe('readyResetReason', () => {
    const lobbyRoom = (ready, changes = {}) => ({
        ...room([member('mia', 1), member('jo', 2, { ready })]),
        gameId: 'playdeal',
        options: { startingHandSize: 5 },
        ...changes,
    });

    it('says the game changed when the host switching games cleared my ready mark', () => {
        expect(readyResetReason(lobbyRoom(true), lobbyRoom(false, { gameId: 'climb' }), 'jo')).toBe('game');
    });

    it('says the options changed when an option change cleared my ready mark', () => {
        expect(readyResetReason(lobbyRoom(true), lobbyRoom(false, { options: { startingHandSize: 7 } }), 'jo')).toBe('options');
    });

    it('stays quiet when I took my own ready back, or was never ready', () => {
        expect(readyResetReason(lobbyRoom(true), lobbyRoom(false), 'jo')).toBeNull();
        expect(readyResetReason(lobbyRoom(false), lobbyRoom(false, { gameId: 'climb' }), 'jo')).toBeNull();
    });

    it('stays quiet on the first update', () => {
        expect(readyResetReason(null, lobbyRoom(false), 'jo')).toBeNull();
    });
});

describe('option fields', () => {
    it('makes a field per default option with plugin hints', () => {
        const fields = optionFields(
            { stockSize: null, teams: false, deck: 'standard', setsToWin: 3 },
            { setsToWin: 4 },
            { stockSize: { label: 'Stock size', min: 5, max: 30, step: 5 }, deck: { choices: ['standard'] } },
        );
        expect(fields.map((field) => field.kind)).toEqual(['number', 'toggle', 'choice', 'number']);
        expect(fields[0]).toMatchObject({ label: 'Stock size', value: null, nullable: true, isDefault: true });
        expect(fields[3]).toMatchObject({ label: 'Sets to win', value: 4, isDefault: false });
    });

    it('leaves an object option to the plugin, and says only whether it was changed', () => {
        const defaults = { deck: { PLUS_1: 18 } };
        const [standard] = optionFields(defaults, { deck: { PLUS_1: 18 } });
        const [changed] = optionFields(defaults, { deck: { PLUS_1: 3 } });
        expect(standard).toMatchObject({ kind: 'custom', isDefault: true });
        expect(formatOptionValue(standard)).toBe('Standard');
        expect(changed.isDefault).toBe(false);
        expect(formatOptionValue(changed)).toBe('Custom');
    });

    it('lets a plugin put an option into words, from all of the options', () => {
        const defaults = { extras: false, deck: { PLUS_1: 18 } };
        const describeExtras = ({ extras, deck }) => (extras ? `${deck.PLUS_1} of +1` : null);
        const fieldsFor = (options) => optionFields(defaults, options, { extras: { label: 'Extras', describe: describeExtras } });

        // Left to the plugin's own editor, though it is a toggle by its default.
        expect(fieldsFor({ extras: true })[0]).toMatchObject({ kind: 'custom', label: 'Extras', isDefault: false });
        expect(formatOptionValue(fieldsFor({ extras: true })[0])).toBe('18 of +1');
        expect(fieldsFor({})[0].isDefault).toBe(true);
    });

    it('tells everyone in the lobby which special cards PlaySkip is played with', () => {
        const { defaultOptions } = playSkip;
        const pillsFor = (options) => {
            const changed = optionFields(defaultOptions, options, gamePluginFor('playskip').options).filter((field) => !field.isDefault);
            return changed.map((field) => `${field.label} ${formatOptionValue(field)}`);
        };
        expect(pillsFor({})).toEqual([]);
        expect(pillsFor({ stepCards: true })).toEqual(['Special cards +2, −1', 'Deck 180 cards']);
        expect(pillsFor({ handSize: 7, stepCards: true, deck: { ...defaultOptions.deck, TIMES_3: 4 } })).toEqual([
            'Cards in hand 7', 'Special cards +2, −1, ×3', 'Deck 184 cards',
        ]);
        // Special cards that are listed but turned off are not in play.
        expect(pillsFor({ deck: { ...defaultOptions.deck, TIMES_3: 4 } })).toEqual([]);

        // A room from before the +1 took the place of the wild.
        const { PLUS_1, ...withoutPlusOnes } = defaultOptions.deck;
        const oldDeck = { ...withoutPlusOnes, WILD: PLUS_1 };
        expect(pillsFor({ ...defaultOptions, deck: oldDeck })).toEqual([]);
        expect(pillsFor({ ...defaultOptions, stepCards: true, deck: oldDeck })).toEqual(['Special cards +2, −1', 'Deck 180 cards']);
    });

    it('formats and steps values inside the range', () => {
        const [stock] = optionFields({ stockSize: null }, {}, { stockSize: { min: 5, max: 30, step: 5 } });
        expect(formatOptionValue(stock)).toBe('Auto');
        expect(stepValue(stock, 1)).toBe(10);
        expect(stepValue({ ...stock, value: 30 }, 1)).toBe(30);
        expect(stepValue({ ...stock, value: 5 }, -1)).toBe(5);
    });

    it('humanises camelCase keys', () => {
        expect(humanise('cardsDrawnPerTurn')).toBe('Cards drawn per turn');
    });
});

describe('invite and title', () => {
    it('prefers the public URL and falls back to the origin', () => {
        expect(inviteUrl('ABC', { publicUrl: 'https://x.trycloudflare.com/', origin: 'http://localhost:7100' })).toBe(
            'https://x.trycloudflare.com/r/ABC',
        );
        expect(inviteUrl('ABC', { publicUrl: null, origin: 'http://localhost:7100' })).toBe('http://localhost:7100/r/ABC');
    });

    it('names the room after its host', () => {
        expect(roomTitle(room([member('mia', 1)]))).toBe('MIA\'s room');
    });

    it('cleans typed room codes', () => {
        expect(cleanRoomCode('k7q4-ab cd0')).toBe('K7Q4ABCD');
    });
});

describe('ranking', () => {
    const seats = [{ seat: 1, playerId: 'mia' }, { seat: 2, playerId: 'jo' }, { seat: 3, playerId: 'raf' }];
    const members = [member('mia', 1), member('jo', 2), member('raf', 3)];

    it('puts winners first, then by score, sharing positions on ties', () => {
        const ranking = rankPlayers({ winners: [2], scores: { 1: 120, 2: 210, 3: 120 } }, seats, members);
        expect(ranking.map((player) => [player.playerId, player.position])).toEqual([['jo', 1], ['mia', 2], ['raf', 2]]);
    });

    it('keeps seat order without scores', () => {
        const ranking = rankPlayers({ winners: [3] }, seats, members);
        expect(ranking.map((player) => player.playerId)).toEqual(['raf', 'mia', 'jo']);
        expect(ranking[0].score).toBeNull();
    });

    it('writes the headline', () => {
        expect(winnerHeadline(rankPlayers({ winners: [1] }, seats, members), 'mia')).toBe('You win');
        expect(winnerHeadline(rankPlayers({ winners: [1] }, seats, members), 'jo')).toBe('MIA wins');
        expect(winnerHeadline(rankPlayers({ winners: [1, 2] }, seats, members), 'raf')).toBe('MIA and JO win');
        expect(winnerHeadline(rankPlayers({ winners: [] }, seats, members), 'raf')).toBe('No winner');
    });
});

describe('describeSeatChanges', () => {
    const seatedRoom = (matchId, ...players) => ({
        ...room(players.map((player, index) => member(player.id, index + 1, { displayName: player.name }))),
        match: { id: matchId, seats: players.map((player, index) => ({ seat: index + 1, playerId: player.id })) },
    });
    const MIA = { id: 'mia', name: 'Mia' };
    const JO = { id: 'jo', name: 'Jo' };
    const before = seatedRoom('m1', MIA, JO);

    it('tells a player who came back from someone who took their seat', () => {
        expect(describeSeatChanges(before, seatedRoom('m1', MIA, { id: 'new', name: 'Jo' }))).toEqual(['Jo is back in the game.']);
        expect(describeSeatChanges(before, seatedRoom('m1', { id: 'new', name: 'Bob' }, JO))).toEqual(['Bob took over Mia\'s seat.']);
    });

    it('stays quiet when no seat changed hands, another match started or there was no room yet', () => {
        expect(describeSeatChanges(before, seatedRoom('m1', { ...MIA, name: 'Mia M' }, JO))).toEqual([]);
        expect(describeSeatChanges(before, seatedRoom('m2', JO, MIA))).toEqual([]);
        expect(describeSeatChanges(undefined, before)).toEqual([]);
        expect(describeSeatChanges(room([]), room([]))).toEqual([]);
    });
});

describe('game registry', () => {
    it('lists only games with a table, hiding the example game', () => {
        const games = pickableGames([{ id: 'playdeal' }, { id: 'climb' }, { id: 'playflip' }]);
        expect(games.map((entry) => entry.id)).toEqual(['playdeal', 'playflip']);
        expect(games[0].plugin.name).toBe('PlayDeal');
    });

    it('formats the player range', () => {
        expect(playerRange({ minPlayers: 2, maxPlayers: 5 })).toBe('2–5 players');
        expect(playerRange({ minPlayers: 2, maxPlayers: 2 })).toBe('2 players');
    });
});

describe('placeholder table helpers', () => {
    it('finds whose turn it is in either view shape', () => {
        expect(turnPlayerOf({ turn: { playerId: 2 } })).toBe(2);
        expect(turnPlayerOf({ round: { turnPlayerId: 3 } })).toBe(3);
        expect(turnPlayerOf({})).toBeNull();
    });

    it('labels legal moves', () => {
        expect(moveLabel({ label: 'Hit', command: { type: 'hit' } })).toBe('Hit');
        expect(moveLabel({ command: { type: 'playCard', cardId: 4, buildPile: 2 } })).toBe('playCard · cardId 4 · buildPile 2');
    });
});
