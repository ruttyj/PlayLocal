import { describe, expect, it } from 'vitest';
import { cardLook, cardName, indexCards, districtSize } from '@/games/playdeal/model/cards.js';
import { NO_SELECTION, answersFor, cardKey, nextStep, sourceKeys, tapTarget, toggleSource, zoneKey, areaKey, playerKey } from '@/games/playdeal/model/targeting.js';
import { checkPick, suggestedPicks, togglePick } from '@/games/playdeal/model/picks.js';
import { bankTotal, collectionRent, opponentsInTurnOrder } from '@/games/playdeal/model/table.js';
import { describeMove, hintFor, requestHeading } from '@/games/playdeal/model/words.js';
import { bigMomentOf, narrate } from '@/games/playdeal/model/narrate.js';
import { buildMatch, cardIdIn } from './fixture.js';

function contextFor(runtime, seat) {
    const view = runtime.view(seat);
    const names = { 1: 'Jo', 2: 'Mia', 3: 'Raf' };
    return {
        view,
        cards: indexCards(view),
        viewerId: seat,
        nameOf: (playerId) => (playerId === seat ? 'You' : names[playerId]),
    };
}

describe('cards', () => {
    it('draws properties, wilds, money and actions from the view', () => {
        const { runtime } = buildMatch({
            hands: { 1: ['PROPERTY_RED_1', 'WILD_PROPERTY_RED_YELLOW', 'CASH_3', 'DEBT_CALL', 'SUPER_WILD_PROPERTY', 'RENT_RED_YELLOW'] },
        });
        const view = runtime.view(1);
        const [red, wild, cash, debt, superWild, rent] = view.hand;

        expect(cardLook(view, red).face).toMatchObject({ band: 'Old Town', title: 'Lantern Row', value: 3 });
        expect(cardLook(view, red).className).toBe('pd-card--property');
        expect(cardLook(view, wild).className).toBe('pd-card--wild');
        expect(cardLook(view, cash).face.big).toBe('3');
        expect(cardLook(view, debt).face.label).toBe('One player pays 5');
        expect(cardLook(view, superWild).className).toBe('pd-card--wild pd-card--rainbow');
        expect(cardLook(view, rent).className).toBe('pd-card--rent');
        expect(cardName(view, rent)).toBe('Rent (Old Town / Market Quarter)');
        expect(districtSize(view, 'black')).toBe(4);
        expect(cardLook(view, null).face).toBeNull();
    });

    it('names the district a super wild sits in, and "Any district" on its own', () => {
        const { runtime } = buildMatch({ hands: { 1: ['SUPER_WILD_PROPERTY'] } });
        const view = runtime.view(1);
        const [superWild] = view.hand;

        expect(cardLook(view, superWild).face.title).toBe('Any district');
        expect(cardLook(view, superWild, { collectionSet: 'red' }).face).toMatchObject({ title: 'Old Town', tone: view.propertySets.red.colorCode });
        expect(cardLook(view, superWild, { collectionSet: 'ambiguous' }).face.title).toBe('Any district');
    });
});

describe('targeting', () => {
    it('walks a property from the hand to a district or a new one', () => {
        const { runtime, state } = buildMatch({
            drawn: true,
            hands: { 1: ['PROPERTY_RED_2'] },
            collections: { 1: [['PROPERTY_RED_1']] },
        });
        const moves = runtime.legalMoves(1);
        const cardId = cardIdIn(state, 'hand:1', 'PROPERTY_RED_2');

        const selection = toggleSource(NO_SELECTION, cardKey(cardId));
        expect(sourceKeys(moves).has(cardKey(cardId))).toBe(true);

        const step = nextStep(moves, selection);
        expect([...step.targetKeys]).toEqual([zoneKey('collection:1'), areaKey('newCollection')]);

        const tap = tapTarget(moves, selection, zoneKey('collection:1'));
        expect(tap.kind).toBe('move');
        expect(tap.move.command).toMatchObject({ type: 'playProperty', cardId, collectionId: 1 });
        expect(tapTarget(moves, selection, 'zone:nowhere').kind).toBe('none');
        expect(toggleSource(selection, cardKey(cardId))).toBe(NO_SELECTION);
    });

    it('takes two taps for a swap: their card, then yours', () => {
        const { runtime, state } = buildMatch({
            drawn: true,
            hands: { 1: ['SWAP_PROPERTY'] },
            collections: { 1: [['PROPERTY_ORANGE_1']], 2: [['PROPERTY_GREEN_1']] },
        });
        const moves = runtime.legalMoves(1);
        const swapId = cardIdIn(state, 'hand:1', 'SWAP_PROPERTY');
        const mine = cardIdIn(state, 'collection:1', 'PROPERTY_ORANGE_1');
        const theirs = cardIdIn(state, 'collection:2', 'PROPERTY_GREEN_1');

        let selection = toggleSource(NO_SELECTION, cardKey(swapId));
        expect(nextStep(moves, selection).targetKeys.has(cardKey(theirs))).toBe(true);

        const first = tapTarget(moves, selection, cardKey(theirs));
        expect(first.kind).toBe('continue');
        selection = first.selection;
        expect([...nextStep(moves, selection).targetKeys]).toEqual([cardKey(mine)]);

        const second = tapTarget(moves, selection, cardKey(mine));
        expect(second.kind).toBe('move');
        expect(second.move.command).toMatchObject({ targetPlayerId: 2, targetCardId: theirs, offeredCardId: mine });

        const ctx = contextFor(runtime, 1);
        expect(describeMove(ctx, second.move)).toBe("Swap your Cider Mill for Mia's Fernwood Estate");
        expect(hintFor(ctx, nextStep(moves, toggleSource(NO_SELECTION, cardKey(swapId))).targetSpots)).toContain('a property to take');
    });

    it('aims rent at a district, then a player, and words the amount', () => {
        const { runtime, state } = buildMatch({
            drawn: true,
            players: [1, 2, 3],
            hands: { 1: ['SUPER_RENT', 'RENT_HIKE'] },
            collections: { 1: [['PROPERTY_RED_1', 'PROPERTY_RED_2']] },
        });
        const moves = runtime.legalMoves(1);
        const rentId = cardIdIn(state, 'hand:1', 'SUPER_RENT');
        let selection = toggleSource(NO_SELECTION, cardKey(rentId));
        selection = tapTarget(moves, selection, zoneKey('collection:1')).selection;
        expect(nextStep(moves, selection).targetKeys).toEqual(new Set([playerKey(2), playerKey(3)]));

        const tap = tapTarget(moves, selection, playerKey(3));
        expect(tap.move.picks[0]).toMatchObject({ field: 'augmentCardIds', min: 0, max: 1 });
        const ctx = contextFor(runtime, 1);
        expect(describeMove(ctx, tap.move)).toBe('Raf pays you 3 rent for Old Town');
        const hiked = { ...tap.move, command: { ...tap.move.command, augmentCardIds: [cardIdIn(state, 'hand:1', 'RENT_HIKE')] } };
        expect(describeMove(ctx, hiked)).toBe('Raf pays you 6 rent for Old Town');
    });
});

describe('picks', () => {
    const valueOf = (cardId) => cardId;
    const pay = { field: 'cardIds', kind: 'cards', options: [1, 2, 3, 5], min: 0, max: 4, minValue: 5 };

    it('follows the payment rule: enough, or everything, and nothing spare', () => {
        expect(checkPick(pay, [5], valueOf).ok).toBe(true);
        expect(checkPick(pay, [2, 3], valueOf).ok).toBe(true);
        expect(checkPick(pay, [3], valueOf)).toMatchObject({ ok: false, problem: '2 more to go' });
        expect(checkPick(pay, [1, 5], valueOf).problem).toMatch(/spare/);
        expect(checkPick({ ...pay, options: [1, 2], minValue: 5 }, [1, 2], valueOf).ok).toBe(true);
        expect(checkPick({ ...pay, options: [], max: 0 }, [], valueOf).ok).toBe(true);
    });

    it('counts min and max, and swaps a single pick', () => {
        const discard = { field: 'cardIds', kind: 'cards', options: [1, 2, 3], min: 1, max: 2 };
        expect(checkPick(discard, []).problem).toBe('Pick 1 more');
        expect(togglePick([1, 2], 3, 2)).toEqual([1, 2]);
        expect(togglePick([1], 3, 1)).toEqual([3]);
        expect(togglePick([1, 3], 3, 2)).toEqual([1]);
        expect(suggestedPicks({ command: { cardIds: [2] } }, discard)).toEqual([2]);
    });
});

describe('table and requests', () => {
    it('totals banks, prices rent and orders opponents after the viewer', () => {
        const { runtime } = buildMatch({
            players: [1, 2, 3],
            banks: { 2: ['CASH_5', 'CASH_2'] },
            collections: { 2: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE']] },
        });
        const view = runtime.view(2);
        const mia = view.players[1];
        expect(bankTotal(view, mia)).toBe(7);
        expect(collectionRent(view, mia.collections[0])).toBe(8 + 3);
        expect(opponentsInTurnOrder(view, 2).map((player) => player.id)).toEqual([3, 1]);
    });

    it('heads the request sheet for the target, then the author after a Nope', () => {
        const { runtime, state } = buildMatch({
            drawn: true,
            hands: { 1: ['DEBT_CALL', 'NOPE'], 2: ['NOPE'] },
            banks: { 2: ['CASH_5'] },
        });
        const debtId = cardIdIn(state, 'hand:1', 'DEBT_CALL');
        const opened = runtime.dispatch({ type: 'playAction', playerId: 1, cardId: debtId, targetPlayerId: 2 });
        expect(opened.ok).toBe(true);

        const miaCtx = contextFor(runtime, 2);
        const request = miaCtx.view.requests[0];
        expect(requestHeading(miaCtx, request).title).toBe('Pay Jo 5');
        const answers = answersFor(runtime.legalMoves(2), request.id);
        expect(answers.pay.picks[0].minValue).toBe(5);
        expect(answers.sayNo).toHaveLength(1);

        const noped = runtime.dispatch(answers.sayNo[0].command);
        const joCtx = contextFor(runtime, 1);
        expect(requestHeading(joCtx, joCtx.view.requests[0]).title).toBe('Mia said Nope');
        expect(narrate(joCtx, noped.events)).toContain('Mia said Nope!');
        expect(bigMomentOf(joCtx, noped.events, null).kind).toBe('nope');
    });

    it('narrates a payment and spots a completed set', () => {
        const { runtime, state } = buildMatch({
            drawn: true,
            hands: { 1: ['PROPERTY_BROWN_2', 'DEBT_CALL'] },
            banks: { 2: ['CASH_3', 'CASH_2'] },
            collections: { 1: [['PROPERTY_BROWN_1']] },
        });
        const before = runtime.view(1);
        const laid = runtime.dispatch({ type: 'playProperty', playerId: 1, cardId: cardIdIn(state, 'hand:1', 'PROPERTY_BROWN_2'), collectionId: 1 });
        const ctx = contextFor(runtime, 1);
        expect(narrate(ctx, laid.events)).toContain('You laid down Tin Yard');
        expect(bigMomentOf(ctx, laid.events, before)).toMatchObject({ kind: 'set', title: 'Backstreets complete' });

        runtime.dispatch({ type: 'playAction', playerId: 1, cardId: cardIdIn(state, 'hand:1', 'DEBT_CALL'), targetPlayerId: 2 });
        const payMove = answersFor(runtime.legalMoves(2), 1).pay;
        const paid = runtime.dispatch(payMove.command);
        expect(paid.ok).toBe(true);
        expect(narrate(contextFor(runtime, 1), paid.events)).toContain('Mia paid you 5');
    });
});
