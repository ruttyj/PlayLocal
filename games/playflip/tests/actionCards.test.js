import { assert } from 'chai';
import { CoreErrors, CoreEvent } from '@play/core';
import { PlayFlipEvent, PlayerStatus, Phase, ChoiceKind } from '../src/index.js';
import {
    startMatch,
    expectOk,
    expectRefused,
    rigRound,
    rigRoundWithoutDeal,
    lineKeys,
    discardKeys,
    statusOf,
    eventsOfType,
    hit,
    stay,
    choose,
} from './helpers.js';

const turnPlayerOf = (runtime) => {
    return runtime.view(1).round.turnPlayerId;
};

describe('PlayFlip action cards', () => {
    describe('Lock In', () => {
        it('asks its drawer to pick any active player, themselves included', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['LOCK_IN'] });

            const result = expectOk(hit(runtime, 1));

            const lockInId = runtime.getStateForTests().zones.cardsIn('line:1')[0];
            const [opened] = eventsOfType(result.events, PlayFlipEvent.CHOICE_OPENED);
            assert.deepEqual(opened, {
                type: PlayFlipEvent.CHOICE_OPENED,
                requestId: opened.requestId,
                kind: ChoiceKind.LOCK_IN,
                chooserId: 1,
                cardId: lockInId,
                options: [1, 2, 3],
            });
            assert.equal(runtime.view(1).phase, Phase.CHOOSING);
            assert.deepEqual(eventsOfType(result.events, CoreEvent.PHASE_CHANGED), [
                { type: CoreEvent.PHASE_CHANGED, playerId: 1, phase: Phase.CHOOSING },
            ]);
            assert.deepEqual(runtime.legalActions(1), ['chooseTarget']);
            assert.deepEqual(runtime.legalActions(2), []);
        });

        it('makes the chosen player bank and leave the round', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['LOCK_IN'], lines: { 2: ['NUMBER_11'] } });
            expectOk(hit(runtime, 1));
            const lockInId = runtime.getStateForTests().zones.cardsIn('line:1')[0];

            const result = expectOk(choose(runtime, 1, 2));

            assert.equal(statusOf(runtime, 2), PlayerStatus.LOCKED_IN);
            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.PLAYER_LOCKED_IN), [
                { type: PlayFlipEvent.PLAYER_LOCKED_IN, playerId: 2, byPlayerId: 1, cardId: lockInId },
            ]);
            assert.equal(turnPlayerOf(runtime), 3, 'the turn skips the locked-in player');
            assert.equal(runtime.view(3).players[1].roundScore, 11);
            assert.isNull(runtime.view(1).choice);
        });

        it('can lock in its own drawer', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['LOCK_IN'] });
            expectOk(hit(runtime, 1));

            expectOk(choose(runtime, 1, 1));

            assert.equal(statusOf(runtime, 1), PlayerStatus.LOCKED_IN);
            assert.equal(turnPlayerOf(runtime), 2);
        });

        it('offers only players still in the round', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4] });
            rigRoundWithoutDeal(runtime, { deck: ['NUMBER_3', 'LOCK_IN'] });
            expectOk(stay(runtime, 1));
            expectOk(hit(runtime, 2));
            expectOk(hit(runtime, 3));

            assert.deepEqual(runtime.view(3).choice.options, [2, 3, 4]);
            expectRefused(choose(runtime, 3, 1), CoreErrors.BAD_TARGET);
        });

        it('locks in its drawer without asking when nobody else is in', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { deck: ['LOCK_IN'], lines: { 1: ['NUMBER_2'], 2: ['NUMBER_6'] } });
            expectOk(stay(runtime, 1));

            const result = expectOk(hit(runtime, 2));

            assert.isEmpty(eventsOfType(result.events, PlayFlipEvent.CHOICE_OPENED));
            assert.lengthOf(eventsOfType(result.events, PlayFlipEvent.PLAYER_LOCKED_IN), 1);
            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.deepEqual(scored.scores, { 1: 2, 2: 6 });
        });

        it('refuses other commands while the choice is open', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['LOCK_IN'] });
            expectOk(hit(runtime, 1));
            const { requestId } = runtime.view(1).choice;

            expectRefused(hit(runtime, 1), CoreErrors.WRONG_PHASE);
            expectRefused(stay(runtime, 1), CoreErrors.WRONG_PHASE);
            expectRefused(
                runtime.dispatch({ type: 'chooseTarget', playerId: 2, requestId, targetPlayerId: 3 }),
                CoreErrors.NOT_YOUR_RESPONSE,
            );
            expectRefused(
                runtime.dispatch({ type: 'chooseTarget', playerId: 1, requestId: 99, targetPlayerId: 3 }),
                CoreErrors.BAD_TARGET,
            );
            expectRefused(
                runtime.dispatch({ type: 'chooseTarget', playerId: 1, requestId, targetPlayerId: 7 }),
                CoreErrors.BAD_TARGET,
            );
        });

        it('refuses chooseTarget when nothing is being chosen', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['LOCK_IN'] });
            expectOk(hit(runtime, 1));
            const { requestId } = runtime.view(1).choice;
            expectOk(choose(runtime, 1, 3));

            expectRefused(
                runtime.dispatch({ type: 'chooseTarget', playerId: 1, requestId, targetPlayerId: 2 }),
                CoreErrors.WRONG_PHASE,
            );
        });
    });

    describe('Triple Draw', () => {
        it('makes the chosen player take the next three cards, then the turn passes on', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['TRIPLE_DRAW', 'NUMBER_1', 'NUMBER_2', 'NUMBER_3'] });
            expectOk(hit(runtime, 1));

            const result = expectOk(choose(runtime, 1, 3));

            assert.deepEqual(lineKeys(runtime, 3), ['NUMBER_1', 'NUMBER_2', 'NUMBER_3']);
            assert.lengthOf(eventsOfType(result.events, PlayFlipEvent.TRIPLE_DRAW_STARTED), 1);
            assert.equal(statusOf(runtime, 3), PlayerStatus.ACTIVE);
            assert.equal(turnPlayerOf(runtime), 2);
        });

        it('can be played on its own drawer', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { deck: ['TRIPLE_DRAW', 'NUMBER_4', 'NUMBER_5', 'NUMBER_6'] });
            expectOk(hit(runtime, 1));

            expectOk(choose(runtime, 1, 1));

            assert.deepEqual(lineKeys(runtime, 1), ['TRIPLE_DRAW', 'NUMBER_4', 'NUMBER_5', 'NUMBER_6']);
            assert.equal(turnPlayerOf(runtime), 2);
        });

        it('stops early when the player busts', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, {
                deck: ['TRIPLE_DRAW', 'NUMBER_1', 'NUMBER_4', 'NUMBER_9'],
                lines: { 2: ['NUMBER_4'] },
            });
            expectOk(hit(runtime, 1));

            expectOk(choose(runtime, 1, 2));

            assert.equal(statusOf(runtime, 2), PlayerStatus.BUSTED);
            assert.deepEqual(lineKeys(runtime, 2), ['NUMBER_4', 'NUMBER_1', 'NUMBER_4']);
            const state = runtime.getStateForTests();
            assert.equal(state.cards.get(state.zones.topCard('deck')).key, 'NUMBER_9', 'the third card was never taken');
        });

        it('stops early, ending the round, on a Lucky Seven', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, {
                deck: ['TRIPLE_DRAW', 'NUMBER_6', 'NUMBER_7', 'NUMBER_8'],
                lines: { 2: ['NUMBER_1', 'NUMBER_2', 'NUMBER_3', 'NUMBER_4', 'NUMBER_5'] },
            });
            expectOk(hit(runtime, 1));

            const result = expectOk(choose(runtime, 1, 2));

            assert.deepEqual(eventsOfType(result.events, PlayFlipEvent.LUCKY_SEVEN), [
                { type: PlayFlipEvent.LUCKY_SEVEN, playerId: 2 },
            ]);
            const [scored] = eventsOfType(result.events, PlayFlipEvent.ROUND_SCORED);
            assert.deepEqual(scored.scores, { 1: 0, 2: 1 + 2 + 3 + 4 + 5 + 6 + 7 + 15 });
            assert.notInclude(discardKeys(runtime), 'NUMBER_8', 'the third card was never taken');
        });

        it('holds a Lock In taken during it until all three cards are taken', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, { deck: ['TRIPLE_DRAW', 'NUMBER_1', 'LOCK_IN', 'NUMBER_2'] });
            expectOk(hit(runtime, 1));

            const result = expectOk(choose(runtime, 1, 2));

            assert.deepEqual(lineKeys(runtime, 2), ['NUMBER_1', 'LOCK_IN', 'NUMBER_2']);
            const [opened] = eventsOfType(result.events, PlayFlipEvent.CHOICE_OPENED);
            assert.equal(opened.kind, ChoiceKind.LOCK_IN);
            assert.equal(opened.chooserId, 2);
            assert.deepEqual(runtime.legalActions(2), ['chooseTarget']);

            expectOk(choose(runtime, 2, 3));

            assert.equal(statusOf(runtime, 3), PlayerStatus.LOCKED_IN);
            assert.equal(turnPlayerOf(runtime), 2, 'player 1\'s turn is over; player 3 is out');
        });

        it('drops held action cards when the player busts', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['TRIPLE_DRAW', 'LOCK_IN', 'NUMBER_9'],
                lines: { 2: ['NUMBER_9'] },
            });
            expectOk(hit(runtime, 1));

            const result = expectOk(choose(runtime, 1, 2));

            assert.equal(statusOf(runtime, 2), PlayerStatus.BUSTED);
            assert.isEmpty(eventsOfType(result.events, PlayFlipEvent.CHOICE_OPENED));
            assert.include(lineKeys(runtime, 2), 'LOCK_IN', 'the Lock In stays on show until the round ends');
            assert.equal(turnPlayerOf(runtime), 3);
        });

        it('chains a Triple Draw taken during another one after the first is done', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['TRIPLE_DRAW', 'TRIPLE_DRAW', 'NUMBER_1', 'NUMBER_2', 'NUMBER_3', 'NUMBER_4', 'NUMBER_5'],
            });
            expectOk(hit(runtime, 1));
            expectOk(choose(runtime, 1, 2));

            assert.deepEqual(lineKeys(runtime, 2), ['TRIPLE_DRAW', 'NUMBER_1', 'NUMBER_2']);
            assert.equal(runtime.view(2).choice.kind, ChoiceKind.TRIPLE_DRAW);

            expectOk(choose(runtime, 2, 3));

            assert.deepEqual(lineKeys(runtime, 3), ['NUMBER_3', 'NUMBER_4', 'NUMBER_5']);
            assert.equal(turnPlayerOf(runtime), 2);
        });

        it('keeps a Lifeline taken during it at once, so it can save a later card', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, {
                deck: ['TRIPLE_DRAW', 'LIFELINE', 'NUMBER_3', 'NUMBER_6'],
                lines: { 2: ['NUMBER_3'] },
            });
            expectOk(hit(runtime, 1));

            const result = expectOk(choose(runtime, 1, 2));

            assert.equal(statusOf(runtime, 2), PlayerStatus.ACTIVE);
            assert.deepEqual(lineKeys(runtime, 2), ['NUMBER_3', 'NUMBER_6']);
            assert.lengthOf(eventsOfType(result.events, PlayFlipEvent.LIFELINE_USED), 1);
        });
    });

    describe('Lifeline', () => {
        it('is kept in front of a player who has none', () => {
            const runtime = startMatch({ players: [1, 2] });
            rigRoundWithoutDeal(runtime, { deck: ['LIFELINE'] });

            expectOk(hit(runtime, 1));

            assert.deepEqual(lineKeys(runtime, 1), ['LIFELINE']);
            assert.isTrue(runtime.view(2).players[0].hasLifeline);
            assert.equal(turnPlayerOf(runtime), 2);
        });

        it('asks a player who draws a second one to give it to another active player without one', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4] });
            rigRoundWithoutDeal(runtime, {
                deck: ['LIFELINE'],
                lines: { 1: ['LIFELINE'], 4: ['LIFELINE'] },
            });

            const result = expectOk(hit(runtime, 1));

            const [opened] = eventsOfType(result.events, PlayFlipEvent.CHOICE_OPENED);
            assert.equal(opened.kind, ChoiceKind.GIVE_LIFELINE);
            assert.deepEqual(opened.options, [2, 3]);
            expectRefused(choose(runtime, 1, 4), CoreErrors.BAD_TARGET);
            expectRefused(choose(runtime, 1, 1), CoreErrors.BAD_TARGET);

            const given = expectOk(choose(runtime, 1, 3));

            assert.deepEqual(lineKeys(runtime, 1), ['LIFELINE']);
            assert.deepEqual(lineKeys(runtime, 3), ['LIFELINE']);
            assert.deepEqual(eventsOfType(given.events, PlayFlipEvent.LIFELINE_GIVEN), [
                { type: PlayFlipEvent.LIFELINE_GIVEN, fromPlayerId: 1, toPlayerId: 3, cardId: opened.cardId },
            ]);
            assert.equal(turnPlayerOf(runtime), 2);
        });

        it('goes to the only player who can take it without asking', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['LIFELINE'],
                lines: { 1: ['LIFELINE'], 2: ['LIFELINE'] },
            });

            const result = expectOk(hit(runtime, 1));

            assert.isEmpty(eventsOfType(result.events, PlayFlipEvent.CHOICE_OPENED));
            assert.deepEqual(lineKeys(runtime, 3), ['LIFELINE']);
        });

        it('is discarded when no other active player can take it', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['LIFELINE'],
                lines: { 1: ['NUMBER_1'], 2: ['LIFELINE'], 3: ['LIFELINE'] },
            });
            expectOk(stay(runtime, 1));
            expectOk(stay(runtime, 2));

            const result = expectOk(hit(runtime, 3));

            assert.deepEqual(lineKeys(runtime, 3), ['LIFELINE']);
            assert.deepEqual(discardKeys(runtime), ['LIFELINE']);
            assert.lengthOf(eventsOfType(result.events, PlayFlipEvent.LIFELINE_DISCARDED), 1);
        });

        it('passes on a second one taken during a Triple Draw before the draw goes on', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRoundWithoutDeal(runtime, {
                deck: ['TRIPLE_DRAW', 'LIFELINE', 'NUMBER_8', 'NUMBER_9'],
                lines: { 1: ['LIFELINE'], 2: ['LIFELINE'] },
            });
            expectOk(hit(runtime, 1));

            // Player 3 has none, so the Lifeline goes to them at once when player 2 has to pass
            // it on; the Triple Draw then carries on.
            expectOk(choose(runtime, 1, 2));

            assert.deepEqual(lineKeys(runtime, 2), ['LIFELINE', 'NUMBER_8', 'NUMBER_9']);
            assert.deepEqual(lineKeys(runtime, 3), ['LIFELINE']);
        });

        it('waits for a pass-on choice in the middle of a Triple Draw', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4] });
            rigRoundWithoutDeal(runtime, {
                deck: ['TRIPLE_DRAW', 'LIFELINE', 'NUMBER_8', 'NUMBER_9'],
                lines: { 2: ['LIFELINE'] },
            });
            expectOk(hit(runtime, 1));
            expectOk(choose(runtime, 1, 2));

            assert.equal(runtime.view(2).choice.kind, ChoiceKind.GIVE_LIFELINE);
            assert.deepEqual(lineKeys(runtime, 2), ['LIFELINE', 'LIFELINE'], 'the second one waits in their line');

            expectOk(choose(runtime, 2, 4));

            assert.deepEqual(lineKeys(runtime, 2), ['LIFELINE', 'NUMBER_8', 'NUMBER_9']);
            assert.deepEqual(lineKeys(runtime, 4), ['LIFELINE']);
        });
    });

    describe('during the deal', () => {
        it('resolves an action card at once, pausing the deal for the choice', () => {
            const runtime = startMatch({ players: [1, 2, 3] });

            rigRound(runtime, { dealerId: 3, deck: ['LOCK_IN', 'NUMBER_5', 'NUMBER_7'] });

            assert.equal(runtime.view(1).phase, Phase.CHOOSING);
            assert.deepEqual(lineKeys(runtime, 2), [], 'the deal waits');
            assert.deepEqual(runtime.legalActions(1), ['chooseTarget']);

            expectOk(choose(runtime, 1, 2));

            assert.deepEqual(lineKeys(runtime, 2), [], 'a locked-in player is skipped by the deal');
            assert.deepEqual(lineKeys(runtime, 3), ['NUMBER_5']);
            assert.equal(turnPlayerOf(runtime), 1);
            assert.equal(runtime.view(1).phase, Phase.TURN);
        });

        it('finishes a Triple Draw before dealing on, and still deals its target a card', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRound(runtime, {
                dealerId: 3,
                deck: ['TRIPLE_DRAW', 'NUMBER_1', 'NUMBER_2', 'NUMBER_3', 'NUMBER_4', 'NUMBER_5'],
            });

            expectOk(choose(runtime, 1, 3));

            assert.deepEqual(lineKeys(runtime, 1), ['TRIPLE_DRAW']);
            assert.deepEqual(lineKeys(runtime, 2), ['NUMBER_4']);
            assert.deepEqual(lineKeys(runtime, 3), ['NUMBER_1', 'NUMBER_2', 'NUMBER_3', 'NUMBER_5']);
        });

        it('passes the first turn on when the player left of the dealer is out after the deal', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            rigRound(runtime, { dealerId: 3, deck: ['LOCK_IN', 'NUMBER_5', 'NUMBER_7'] });

            expectOk(choose(runtime, 1, 1));

            assert.equal(turnPlayerOf(runtime), 2);
            assert.deepEqual(runtime.legalActions(2), ['hit', 'stay']);
        });
    });
});
