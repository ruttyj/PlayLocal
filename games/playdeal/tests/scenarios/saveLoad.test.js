import { assert } from 'chai';
import PlayDealGame from '../../src/PlayDealGame.js';
import { SAVE_VERSION } from '../../src/PlayDealGame.js';
import { DECKS } from '../../src/cards/decks.js';
import { Command } from '../../src/protocol/commands.js';
import { Stage } from '../../src/protocol/stages.js';
import { Phase } from '../../src/rules/phases.js';
import { RequestStatus } from '../../src/state/Request.js';
import { expectOk } from '../helpers/expectResult.js';
import { requestOpenedFor } from '../helpers/requests.js';

// Save and load by replaying the command log (E3). buildTestGame changes the state directly,
// outside dispatch, so these games are built only through commands: a save holds nothing else.

// --- Checking a round trip --------------------------------------------

// Saves, goes through JSON as a real save would, and loads.
const roundTrip = (game) => {
    const stored = JSON.stringify(game.save());
    return PlayDealGame.load(JSON.parse(stored));
};

// The loaded game must look the same to every player and save the same again.
const assertSameGame = (game, loaded) => {
    for (const player of game.getView(1).players) {
        assert.deepEqual(loaded.getView(player.id), game.getView(player.id), `player ${player.id}'s view`);
    }
    assert.deepEqual(loaded.save(), game.save());
};

// --- A simple player that only reads its view ---------------------------

// Sends the command and reports whether it was accepted. Refused commands are fine here: the
// player tries things and the game decides, and refused commands never reach the log.
const tryCommand = (game, command) => {
    return game.dispatch(command).ok;
};

const definitionOf = (view, card) => {
    return view.definitions[card.key];
};

// The cards the player could pay with, bank first, then collections; cards worth 0 can't pay.
const payableCards = (view, playerId) => {
    const player = view.players.find(candidate => candidate.id === playerId);
    const cards = [...player.bank];
    for (const collection of player.collections) {
        cards.push(...collection.cards);
    }
    return cards.filter(card => (definitionOf(view, card).value || 0) > 0);
};

const totalValue = (view, cards) => {
    let total = 0;
    for (const card of cards) {
        total += definitionOf(view, card).value;
    }
    return total;
};

// Picks cards until the debt is covered, then drops any card that isn't needed (no change is
// given, and paying a card that isn't needed is refused). With too little, pays everything.
const choosePayment = (view, playerId, amount) => {
    const chosen = [];
    for (const card of payableCards(view, playerId)) {
        if (totalValue(view, chosen) >= amount) {
            break;
        }
        chosen.push(card);
    }

    for (const card of [...chosen]) {
        const without = chosen.filter(other => other !== card);
        if (totalValue(view, without) >= amount) {
            chosen.splice(chosen.indexOf(card), 1);
        }
    }
    return chosen.map(card => card.id);
};

// A target with a "No" says it once; whoever answers after that gives in or pays.
const answerRequest = (game, request) => {
    const playerId = request.respondentId;
    const view = game.getView(playerId);
    const nope = view.hand.find(card => card.key === 'NOPE');
    const isFirstAnswer = request.noChain.length === 0;

    if (nope && isFirstAnswer && request.contestable) {
        return tryCommand(game, { type: Command.SAY_NO, playerId, requestId: request.id, cardId: nope.id });
    }
    if (playerId === request.targetId) {
        const cardIds = choosePayment(view, playerId, request.payload.amount);
        return tryCommand(game, { type: Command.PAY, playerId, requestId: request.id, cardIds });
    }
    return tryCommand(game, { type: Command.GIVE_IN, playerId, requestId: request.id });
};

// The author puts each card they were paid into a new collection.
const placePendingCards = (game, authorId) => {
    for (const pending of game.getView(authorId).pending) {
        for (const card of pending.cards) {
            tryCommand(game, {
                type: Command.PLACE_PROPERTY,
                playerId: authorId,
                requestId: pending.requestId,
                cardId: card.id,
            });
        }
    }
};

// Answers requests until none is left unresolved. False when the game got stuck.
const settleRequests = (game, authorId) => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
        const view = game.getView(authorId);
        const open = view.requests.find(request => request.status === RequestStatus.OPEN);
        if (open) {
            answerRequest(game, open);
        } else {
            placePendingCards(game, authorId);
        }

        if (game.getView(authorId).turn.phase !== Phase.RESPONSES) {
            return true;
        }
    }
    return false;
};

// Action cards aimed at one player go at the next player; rent is charged for the first
// collection. Fields a card doesn't use are refused, so both shapes are tried.
const tryPlayAction = (game, view, card) => {
    const playerId = view.viewerId;
    const me = view.players.find(player => player.id === playerId);
    const nextPlayer = view.players.find(player => player.id !== playerId);
    const collectionId = me.collections.length > 0 ? me.collections[0].id : undefined;

    const aimedAtOne = { type: Command.PLAY_ACTION, playerId, cardId: card.id, targetPlayerId: nextPlayer.id, collectionId };
    const aimedAtAll = { type: Command.PLAY_ACTION, playerId, cardId: card.id, collectionId };
    return tryCommand(game, aimedAtOne) || tryCommand(game, aimedAtAll);
};

// Tries each card in hand: as a property, then as an action, then into the bank. "No" cards
// are kept for answering requests.
const playHand = (game, playerId) => {
    for (const card of game.getView(playerId).hand) {
        const view = game.getView(playerId);
        const isStillInHand = view.hand.some(handCard => handCard.id === card.id);
        const isKept = card.key === 'NOPE';
        if (!isStillInHand || isKept || view.status.stage !== Stage.PLAYING) {
            continue;
        }

        const played = tryCommand(game, { type: Command.PLAY_PROPERTY, playerId, cardId: card.id })
            || tryPlayAction(game, view, card)
            || tryCommand(game, { type: Command.BANK_CARD, playerId, cardId: card.id });
        if (played && !settleRequests(game, playerId)) {
            return;
        }
    }
};

// Discards from the bottom of the hand until the turn can end.
const discardDownToLimit = (game, playerId) => {
    const view = game.getView(playerId);
    if (view.turn.phase !== Phase.DISCARD) {
        return;
    }
    const extra = view.hand.length - view.settings.maxHandSize;
    const cardIds = view.hand.slice(0, extra).map(card => card.id);
    expectOk(game.dispatch({ type: Command.DISCARD, playerId, cardIds }));
};

const playTurn = (game) => {
    const playerId = game.getView(1).turn.playerId;
    expectOk(game.dispatch({ type: Command.DRAW_CARDS, playerId }));
    playHand(game, playerId);
    if (game.getView(playerId).status.stage !== Stage.PLAYING) {
        return;
    }
    if (game.getView(playerId).turn.phase === Phase.RESPONSES) {
        return;
    }
    expectOk(game.dispatch({ type: Command.END_TURN, playerId }));
    discardDownToLimit(game, playerId);
};

// Plays up to turnCount turns, stopping early if the game is won or a request got stuck.
const playTurns = (game, turnCount) => {
    for (let turn = 0; turn < turnCount; turn += 1) {
        const view = game.getView(1);
        const canGoOn = view.status.stage === Stage.PLAYING && view.turn.phase === Phase.DRAW;
        if (!canGoOn) {
            return;
        }
        playTurn(game);
    }
};

// --- A scripted game: moves, wilds, taking, buildings and a win ---------

// The deck for the scripted game, bottom first: with shuffle off, cards are drawn from the end of
// this list. Read bottom up, it is the draws in order: player 1's opening 5, player 2's 5, then 2
// each turn. The CASH_5s at the bottom are never drawn; they keep the deck from running out.
const SCRIPTED_DECK = {
    CASH_5: 4,
    CASH_3: 1,              // turn 5, player 1
    HOSTILE_TAKEOVER: 1,
    CASH_2: 1,              // turn 4, player 2
    CASH_1: 1,
    STEAL_PROPERTY: 1,      // turn 3, player 1
    SWAP_PROPERTY: 1,
    PROPERTY_ORANGE_1: 1,   // turn 2, player 2 (an empty hand draws 5)
    PROPERTY_YELLOW_1: 1,
    PROPERTY_GREEN_3: 1,
    PROPERTY_GREEN_2: 1,
    PROPERTY_GREEN_1: 1,
    HOUSE: 1,               // turn 1, player 1
    PROPERTY_BLUE_1: 1,
    WILD_PROPERTY_GREEN_BLUE: 1,
    PROPERTY_BROWN_2: 1,
    PROPERTY_BROWN_1: 1,
};

// The id of the first card with this key: card ids are given out from 1 in deck-list order.
const scriptedCardId = (key) => {
    let nextId = 1;
    for (const [deckKey, count] of Object.entries(SCRIPTED_DECK)) {
        if (deckKey === key) {
            return nextId;
        }
        nextId += count;
    }
    throw new Error(`${key} is not in the scripted deck`);
};

// Sends a command that must be accepted, and returns its result.
const send = (game, command) => {
    return expectOk(game.dispatch(command));
};

// The id of the player's collection holding the card, read from their view.
const collectionHolding = (game, playerId, key) => {
    const cardId = scriptedCardId(key);
    const me = game.getView(playerId).players.find(player => player.id === playerId);
    for (const collection of me.collections) {
        if (collection.cards.some(card => card.id === cardId)) {
            return collection.id;
        }
    }
    throw new Error(`Player ${playerId} has no collection holding ${key}`);
};

const playProperty = (game, playerId, key, collectionId) => {
    send(game, { type: Command.PLAY_PROPERTY, playerId, cardId: scriptedCardId(key), collectionId });
};

// Player 1 plays a card that takes property from player 2, who gives in. Returns the request id.
const takeFromPlayer2 = (game, key, fields) => {
    const played = send(game, {
        type: Command.PLAY_ACTION,
        playerId: 1,
        cardId: scriptedCardId(key),
        targetPlayerId: 2,
        ...fields,
    });
    const requestId = requestOpenedFor(played, 2);
    send(game, { type: Command.GIVE_IN, playerId: 2, requestId });
    return requestId;
};

// Player 1 places a card waiting in the request's pending zone into a new collection.
const placeTaken = (game, requestId, key) => {
    send(game, { type: Command.PLACE_PROPERTY, playerId: 1, requestId, cardId: scriptedCardId(key) });
};

// Turn 1: player 1 flips a wild there and back, completes brown and starts blue with the wild.
const playScriptedTurn1 = (game) => {
    send(game, { type: Command.DRAW_CARDS, playerId: 1 });
    const wild = scriptedCardId('WILD_PROPERTY_GREEN_BLUE');
    send(game, { type: Command.FLIP_WILD, playerId: 1, cardId: wild });
    send(game, { type: Command.FLIP_WILD, playerId: 1, cardId: wild });

    playProperty(game, 1, 'PROPERTY_BROWN_1');
    playProperty(game, 1, 'PROPERTY_BROWN_2', collectionHolding(game, 1, 'PROPERTY_BROWN_1'));
    playProperty(game, 1, 'WILD_PROPERTY_GREEN_BLUE');
    send(game, { type: Command.END_TURN, playerId: 1 });
};

// Turn 2: player 2 completes green.
const playScriptedTurn2 = (game) => {
    send(game, { type: Command.DRAW_CARDS, playerId: 2 });
    playProperty(game, 2, 'PROPERTY_GREEN_1');
    const greenCollectionId = collectionHolding(game, 2, 'PROPERTY_GREEN_1');
    playProperty(game, 2, 'PROPERTY_GREEN_2', greenCollectionId);
    playProperty(game, 2, 'PROPERTY_GREEN_3', greenCollectionId);
    send(game, { type: Command.END_TURN, playerId: 2 });
};

// Turn 3: player 1 plays a blue, moves the wild onto it to complete blue, and builds a house
// on brown. The steal and swap cards stay in hand.
const playScriptedTurn3 = (game) => {
    send(game, { type: Command.DRAW_CARDS, playerId: 1 });
    playProperty(game, 1, 'PROPERTY_BLUE_1');
    send(game, {
        type: Command.MOVE_PROPERTY,
        playerId: 1,
        cardId: scriptedCardId('WILD_PROPERTY_GREEN_BLUE'),
        collectionId: collectionHolding(game, 1, 'PROPERTY_BLUE_1'),
    });
    send(game, {
        type: Command.ADD_BUILDING,
        playerId: 1,
        cardId: scriptedCardId('HOUSE'),
        collectionId: collectionHolding(game, 1, 'PROPERTY_BROWN_1'),
    });
    send(game, { type: Command.END_TURN, playerId: 1 });
};

// Turn 4: player 2 starts a yellow and an orange collection and banks a card.
const playScriptedTurn4 = (game) => {
    send(game, { type: Command.DRAW_CARDS, playerId: 2 });
    playProperty(game, 2, 'PROPERTY_YELLOW_1');
    playProperty(game, 2, 'PROPERTY_ORANGE_1');
    send(game, { type: Command.BANK_CARD, playerId: 2, cardId: scriptedCardId('CASH_1') });
    send(game, { type: Command.END_TURN, playerId: 2 });
};

// Turn 5: player 1 steals the yellow, swaps it for the orange, then takes the green set with a
// Hostile Takeover. Brown, blue and green make three complete sets: player 1 wins.
const playScriptedTurn5 = (game) => {
    send(game, { type: Command.DRAW_CARDS, playerId: 1 });

    const stealId = takeFromPlayer2(game, 'STEAL_PROPERTY', { targetCardId: scriptedCardId('PROPERTY_YELLOW_1') });
    placeTaken(game, stealId, 'PROPERTY_YELLOW_1');

    const swapId = takeFromPlayer2(game, 'SWAP_PROPERTY', {
        targetCardId: scriptedCardId('PROPERTY_ORANGE_1'),
        offeredCardId: scriptedCardId('PROPERTY_YELLOW_1'),
    });
    placeTaken(game, swapId, 'PROPERTY_ORANGE_1');

    takeFromPlayer2(game, 'HOSTILE_TAKEOVER', { targetCollectionId: collectionHolding(game, 2, 'PROPERTY_GREEN_1') });
};

const playScriptedGame = () => {
    const game = new PlayDealGame({ seed: 'scripted', deckList: SCRIPTED_DECK, dealOnStart: false, shuffle: false });
    expectOk(game.dispatch({ type: Command.JOIN_GAME }));
    expectOk(game.dispatch({ type: Command.JOIN_GAME }));
    expectOk(game.dispatch({ type: Command.START_GAME }));

    playScriptedTurn1(game);
    playScriptedTurn2(game);
    playScriptedTurn3(game);
    playScriptedTurn4(game);
    playScriptedTurn5(game);
    return game;
};

const startedGame = (setup, playerCount) => {
    const game = new PlayDealGame(setup);
    for (let joined = 0; joined < playerCount; joined += 1) {
        expectOk(game.dispatch({ type: Command.JOIN_GAME }));
    }
    expectOk(game.dispatch({ type: Command.START_GAME }));
    return game;
};

// --- Tests ------------------------------------------------------------

describe('Save and load', () => {
    describe('a loaded game looks the same to every player', () => {
        it('in the lobby', () => {
            const game = new PlayDealGame({ seed: 'lobby' });
            expectOk(game.dispatch({ type: Command.JOIN_GAME }));

            assertSameGame(game, roundTrip(game));
        });

        it('right after a shuffled start and deal', () => {
            const game = startedGame({ seed: 'start' }, 3);

            assertSameGame(game, roundTrip(game));
        });

        for (const seed of ['alpha', 'bravo', 'charlie', 'delta']) {
            it(`after a played-out standard game (seed "${seed}")`, () => {
                const game = startedGame({ seed }, 3);
                playTurns(game, 40);

                assert.isAbove(game.save().commands.length, 40, 'the game should have gone somewhere');
                assertSameGame(game, roundTrip(game));
            });
        }

        it('in the middle of a turn, with a request waiting on an answer', () => {
            const deckList = { CASH_1: 6, NOPE: 2, CASH_2: 2, BLOCK_PARTY: 1 };
            const game = startedGame({ seed: 'blockParty', deckList, shuffle: false }, 2);
            expectOk(game.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }));
            const blockParty = game.findCardForTests('hand:1', 'BLOCK_PARTY');
            const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: blockParty }));
            const requestId = requestOpenedFor(played, 2);
            const nope = game.findCardForTests('hand:2', 'NOPE');
            expectOk(game.dispatch({ type: Command.SAY_NO, playerId: 2, requestId, cardId: nope }));

            const loaded = roundTrip(game);

            assertSameGame(game, loaded);
            assert.equal(loaded.getView(1).turn.phase, Phase.RESPONSES);
            assert.equal(loaded.getView(1).requests[0].respondentId, 1);
        });

        it('after moves, wild flips, a house, a steal, a swap and a Hostile Takeover that wins', () => {
            const game = playScriptedGame();
            assert.equal(game.getView(1).status.stage, Stage.FINISHED, 'the script should end in a win');
            assert.equal(game.getView(1).status.winnerId, 1);

            const loaded = roundTrip(game);

            assertSameGame(game, loaded);
            assert.equal(loaded.getView(2).status.stage, Stage.FINISHED);
            assert.equal(loaded.getView(2).status.winnerId, 1);
        });

        it('started without a seed (the random seed is saved)', () => {
            const game = startedGame({}, 2);
            playTurns(game, 6);

            assertSameGame(game, roundTrip(game));
        });

        it('with a test deck and custom settings', () => {
            const game = startedGame({
                seed: 'small',
                deckList: DECKS.propertyWildCashAction,
                settings: { setsToWin: 2, actionsPerTurn: 4 },
            }, 2);
            playTurns(game, 30);

            const loaded = roundTrip(game);

            assertSameGame(game, loaded);
            assert.equal(loaded.getView(1).settings.setsToWin, 2);
        });
    });

    describe('the save', () => {
        it('holds the version, the setup and the accepted commands only', () => {
            const game = new PlayDealGame({ seed: 'log', dealOnStart: false });
            expectOk(game.dispatch({ type: Command.JOIN_GAME }));
            assert.isFalse(game.dispatch({ type: Command.START_GAME }).ok, 'one player is too few');
            expectOk(game.dispatch({ type: Command.JOIN_GAME }));
            expectOk(game.dispatch({ type: Command.START_GAME }));

            const saved = game.save();

            assert.equal(saved.version, SAVE_VERSION);
            assert.equal(saved.setup.seed, 'log');
            assert.isFalse(saved.setup.dealOnStart);
            assert.deepEqual(saved.commands, [
                { type: Command.JOIN_GAME },
                { type: Command.JOIN_GAME },
                { type: Command.START_GAME },
            ]);
        });

        it('keeps a copy of each command, so changing it after dispatch changes nothing', () => {
            const game = startedGame({ seed: 'copy', deckList: { CASH_1: 20 }, shuffle: false }, 2);
            const command = { type: Command.DRAW_CARDS, playerId: 1 };
            expectOk(game.dispatch(command));

            command.playerId = 2;

            assert.equal(game.save().commands[3].playerId, 1);
        });

        it('a save changed afterwards does not change the game', () => {
            const game = startedGame({ seed: 'detached' }, 2);
            const saved = game.save();

            saved.commands.length = 0;
            saved.setup.settings.maxHandSize = 1;

            assert.lengthOf(game.save().commands, 3);
            assert.equal(game.save().setup.settings.maxHandSize, 7);
        });
    });

    describe('loading refuses', () => {
        it('a save of another version', () => {
            const saved = startedGame({ seed: 'old' }, 2).save();
            saved.version = SAVE_VERSION + 1;

            assert.throws(() => PlayDealGame.load(saved), /version/);
        });

        it('a save whose commands no longer replay', () => {
            const saved = startedGame({ seed: 'broken' }, 2).save();
            saved.commands.push({ type: Command.BANK_CARD, playerId: 2, cardId: 1 });

            assert.throws(() => PlayDealGame.load(saved), /bankCard failed/);
        });
    });
});
