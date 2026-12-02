import { assert } from 'chai';
import { GameRuntime, CoreErrors } from '@play/core';
import { PlayFlipEvent, Phase } from '../src/index.js';
import {
    playFlip,
    startMatch,
    expectOk,
    expectRefused,
    rigRoundWithoutDeal,
    eventsOfType,
    hit,
    stay,
    playOutWithBots,
} from './helpers.js';

describe('PlayFlip matches', () => {
    describe('the definition', () => {
        it('takes 2 to 8 players', () => {
            assert.equal(playFlip.minPlayers, 2);
            assert.equal(playFlip.maxPlayers, 8);
            assert.throws(() => startMatch({ players: [1] }), /2 to 8/);
            assert.throws(() => startMatch({ players: [1, 2, 3, 4, 5, 6, 7, 8, 9] }), /2 to 8/);
            startMatch({ players: [1, 2, 3, 4, 5, 6, 7, 8] });
        });

        it('plays to 200 with a 15-point Lucky Seven bonus by default', () => {
            assert.deepEqual(playFlip.defaultOptions, { targetScore: 200, luckySevenBonus: 15 });
            assert.deepEqual(startMatch().view(1).options, { targetScore: 200, luckySevenBonus: 15 });
        });

        it('refuses bad options', () => {
            assert.throws(() => startMatch({ options: { targetScore: 0 } }), /targetScore/);
            assert.throws(() => startMatch({ options: { targetScore: 2.5 } }), /targetScore/);
            assert.throws(() => startMatch({ options: { luckySevenBonus: -1 } }), /luckySevenBonus/);
            assert.throws(() => startMatch({ options: { targetScore: 1e300 } }), /targetScore/);
            assert.throws(() => startMatch({ options: { targetScore: 1001 } }), /targetScore/);
            assert.throws(() => startMatch({ options: { luckySevenBonus: 101 } }), /luckySevenBonus/);
            assert.throws(() => startMatch({ options: { winAt: 100 } }), /no option "winAt"/);
        });
    });

    describe('ending the match', () => {
        it('ends at the end of a round once someone reaches the target, highest total winning', () => {
            const runtime = startMatch({ players: [1, 2], options: { targetScore: 50 } });
            rigRoundWithoutDeal(runtime, {
                lines: { 1: ['NUMBER_10'], 2: ['NUMBER_5'] },
                totals: { 1: 45, 2: 48 },
            });

            const first = expectOk(stay(runtime, 1));
            assert.isNull(runtime.outcome(), 'the round is not over yet');
            assert.isEmpty(eventsOfType(first.events, PlayFlipEvent.MATCH_OVER));

            const result = expectOk(stay(runtime, 2));

            assert.deepEqual(runtime.outcome(), { winners: [1], scores: { 1: 55, 2: 53 } });
            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.MATCH_OVER), [
                { type: PlayFlipEvent.MATCH_OVER, winners: [1], totals: { 1: 55, 2: 53 } },
            ]);
            assert.isNull(runtime.view(1).phase);
            assert.deepEqual(runtime.view(2).winners, [1]);
        });

        it('lets players tied on the highest total share the win', () => {
            const runtime = startMatch({ players: [1, 2, 3], options: { targetScore: 50 } });
            rigRoundWithoutDeal(runtime, {
                lines: { 1: ['NUMBER_10'], 2: ['NUMBER_5'], 3: ['NUMBER_4'] },
                totals: { 1: 45, 2: 50, 3: 0 },
            });

            expectOk(stay(runtime, 1));
            expectOk(stay(runtime, 2));
            expectOk(stay(runtime, 3));

            assert.deepEqual(runtime.outcome(), { winners: [1, 2], scores: { 1: 55, 2: 55, 3: 4 } });
        });

        it('refuses every command once the match is over', () => {
            const runtime = startMatch({ players: [1, 2], options: { targetScore: 1 } });
            rigRoundWithoutDeal(runtime, { lines: { 1: ['NUMBER_10'], 2: ['NUMBER_5'] } });
            expectOk(stay(runtime, 1));
            expectOk(stay(runtime, 2));

            expectRefused(hit(runtime, 1), CoreErrors.GAME_OVER);
            assert.deepEqual(runtime.legalActions(1), []);
            assert.deepEqual(runtime.legalActions(2), []);
        });

        it('deals the next round when nobody has reached the target', () => {
            const runtime = startMatch({ players: [1, 2], options: { targetScore: 100 } });
            rigRoundWithoutDeal(runtime, { lines: { 1: ['NUMBER_10'], 2: ['NUMBER_5'] } });
            expectOk(stay(runtime, 1));
            expectOk(stay(runtime, 2));

            assert.isNull(runtime.outcome());
            assert.equal(runtime.view(1).round.number, 2);
            assert.equal(runtime.view(1).phase, Phase.TURN);
        });
    });

    describe('scripted bots', () => {
        it('play a whole match to an end, sending only legal commands', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4], seed: 'bots' });

            const sent = playOutWithBots(runtime);

            const result = runtime.outcome();
            assert.isAbove(sent, 20);
            assert.isNotEmpty(result.winners);
            const best = Math.max(...Object.values(result.scores));
            assert.isAtLeast(best, 200);
            for (const winnerId of result.winners) {
                assert.equal(result.scores[winnerId], best);
            }
        });

        it('end every match they play, across seeds and table sizes', () => {
            for (let seed = 1; seed <= 12; seed += 1) {
                const playerCount = 2 + (seed % 7);
                const players = Array.from({ length: playerCount }, (unused, index) => index + 1);
                const runtime = startMatch({ players, seed, options: { targetScore: 120 } });

                playOutWithBots(runtime, { stayAt: 10 + seed * 2 });

                assert.isNotNull(runtime.outcome(), `seed ${seed}`);
            }
        });

        it('replay the same match from the same seed', () => {
            const first = startMatch({ players: [1, 2, 3], seed: 'again' });
            const second = startMatch({ players: [1, 2, 3], seed: 'again' });

            playOutWithBots(first);
            playOutWithBots(second);

            assert.deepEqual(first.save(), second.save());
            assert.deepEqual(first.outcome(), second.outcome());
        });
    });

    describe('saving and loading', () => {
        it('replays a save to the same match, every player seeing the same view', () => {
            const runtime = startMatch({ players: [1, 2, 3], seed: 'save me', options: { targetScore: 150 } });
            playOutWithBots(runtime, { stayAt: 18 });

            const saved = JSON.parse(JSON.stringify(runtime.save()));
            const loaded = GameRuntime.load(playFlip, saved);

            assert.deepEqual(loaded.save(), runtime.save());
            assert.deepEqual(loaded.outcome(), runtime.outcome());
            for (const playerId of [1, 2, 3]) {
                assert.deepEqual(loaded.view(playerId), runtime.view(playerId));
            }
        });

        it('replays a save taken mid-round, waiting on the same player', () => {
            const runtime = startMatch({ players: [1, 2, 3], seed: 'midway' });
            for (let index = 0; index < 15 && runtime.outcome() === null; index += 1) {
                const playerId = runtime.view(1).round.turnPlayerId;
                if (runtime.legalActions(playerId).includes('hit')) {
                    expectOk(hit(runtime, playerId));
                } else {
                    break;
                }
            }

            const loaded = GameRuntime.load(playFlip, JSON.parse(JSON.stringify(runtime.save())));

            for (const playerId of [1, 2, 3]) {
                assert.deepEqual(loaded.view(playerId), runtime.view(playerId));
                assert.deepEqual(loaded.legalActions(playerId), runtime.legalActions(playerId));
            }
        });
    });
});
