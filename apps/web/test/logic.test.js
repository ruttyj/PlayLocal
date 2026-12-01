import { describe, expect, it } from 'vitest';
import { formatOptionValue, humanise, inviteUrl, lobbyAction, optionFields, roomTitle, stepValue } from '../src/lobby/lobbyLogic.js';
import { rankPlayers, winnerHeadline } from '../src/match/ranking.js';
import { pickableGames, playerRange } from '../src/games/registry.js';
import { moveLabel, turnPlayerOf } from '../src/games/placeholder/PlaceholderTable.jsx';
import { cleanRoomCode } from '../src/routes/HomeRoute.jsx';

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
        expect(lobbyAction(room(members), 'jo', game)).toMatchObject({ label: 'Not ready', body: { ready: false } });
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
