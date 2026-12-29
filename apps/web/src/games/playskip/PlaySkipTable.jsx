// PlaySkip's table (D1 option A "Builds in the middle", G1 option B "select, then tap where it
// goes"). Everything a player can do comes from the server's legalMoves: a card is selectable
// when a move starts with it, and the places those moves go glow. While a play is on its way to the
// server, the table shows it made and offers what fits after it (onTheirWay.js). Card flights come from
// the cardMoved events (F1), with the cinematic timing when a pile reaches 12 and clears.
//
// Plugin Table contract: { match, room, players, me, sendCommand, readOnly, onPlayedThrough },
// where match is this seat's MatchUpdate { seat, events, view, legalMoves, outcome, ... } and
// players are [{ seat, playerId, name, color, online, isMe }].
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import {
    Avatar,
    Card,
    DragGhost,
    FullScreenMoment,
    Hand,
    ZoneTransitionProvider,
    cardWidths,
    playCuesFor,
    useCardDrag,
    useMediaQuery,
    useMotionPreset,
    useZoneAnchor,
} from '@play/ui-kit';
import { cardWord, faceOf } from './faces.js';
import { CALLOUT } from './callouts.js';
import { isBigMoment, undoEnding } from './events.js';
import {
    useCallouts,
    useClearBursts,
    useCommandSender,
    useEventSegments,
    useFlights,
    useHasMoved,
    useLowStock,
    usePlaySkipCues,
    useSeenCards,
    useStreak,
    useSwapChoice,
    useTargeting,
    useTurnNudge,
    useTurnStartCount,
    useTurnTitle,
    useWideLayout,
} from './hooks.js';
import { lowStockMoment, milestoneMoment, turnMoment, undoMoment } from './moments.js';
import { movesToOffer, withPlays } from './onTheirWay.js';
import {
    countCards,
    countOf,
    handZoneId,
    isAboutDiscard,
    nameOf,
    outcomeSummary,
    readBuildPiles,
    readOpponents,
    readOwnBoard,
    undoQuestion,
    undoWaitingLine,
    undoWaitingText,
} from './tableModel.js';
import { sourcelessMove } from './targeting.js';
import { OpponentStrip } from './Opponents.jsx';
import { BuildRow } from './BuildPiles.jsx';
import { OwnBoard } from './OwnBoard.jsx';
import './playskip.css';

const NO_MOVES = [];
// Moves into a zone this screen doesn't draw (another player's hand) fly to that player's seat.
const PER_PLAYER_KINDS = ['hand', 'stock', 'discard'];
// How long each big callout shows.
const CALLOUT_MS = { [CALLOUT.TURN]: 1200, [CALLOUT.LOW_STOCK]: 1600, [CALLOUT.STREAK]: 1700, [CALLOUT.UNDO]: 1600 };
const COMPACT_QUERY = '(orientation: landscape) and (max-height: 520px)';
// What the table is laid out around. The host can choose more, which playskip.css then makes room for
// (data-big-hand, data-many-piles).
const USUAL_HAND_SIZE = 5;
const USUAL_DISCARD_PILES = 4;

// --- Turn bar -------------------------------------------------------------------

function DeckPill({ count }) {
    const anchorRef = useZoneAnchor('deck');
    return (
        <span ref={anchorRef} className="pill pc-deck" aria-label={`Draw pile, ${count} cards`}>
            <span className="pc-deck__back" aria-hidden="true" />
            <span className="pc-deck__word">Draw</span> {count}
        </span>
    );
}

/**
 * undoRequest: the open request to take a play back, for the viewer who asked or approved, or null.
 * swapStep: what the viewer does next in the Swap they have open, or null.
 */
function TurnWho({ turnSeat, mySeat, players, undoRequest, swapStep }) {
    if (turnSeat === null) {
        return <span className="text-tx-2">Match over</span>;
    }
    if (swapStep) {
        return (
            <span className="pc-turn-banner" data-waiting="">
                Your turn
                {/* The line under the hand says it to screen readers. */}
                <span className="pc-turn-banner__waiting" aria-hidden="true">{swapStep}</span>
            </span>
        );
    }
    if (turnSeat === mySeat && undoRequest) {
        return (
            <span className="pc-turn-banner" data-waiting="">
                Your turn
                <span className="pc-turn-banner__waiting" aria-hidden="true">
                    {undoWaitingLine(undoRequest, players, mySeat)}
                </span>
                <span className="sr-only">{undoWaitingText(undoRequest, players, mySeat, turnSeat)}</span>
            </span>
        );
    }
    if (turnSeat === mySeat) {
        return <span className="pc-turn-banner">Your turn</span>;
    }
    // Asking for a discard back, in the next player's turn.
    if (undoRequest?.playerId === mySeat) {
        return (
            <>
                <span className="sr-only">{undoWaitingText(undoRequest, players, mySeat, turnSeat)}</span>
                <span aria-hidden="true">{undoWaitingLine(undoRequest, players, mySeat)}</span>
            </>
        );
    }

    const player = players.find((candidate) => candidate.seat === turnSeat);
    return (
        <>
            <Avatar name={player?.name ?? '?'} color={player?.color} size="sm" />
            <span>{nameOf(players, turnSeat, mySeat)}&apos;s turn</span>
        </>
    );
}

/** Whether another player may take their last play back, with this viewer's answers (their legal moves). */
function UndoPrompt({ question, answers, isSending, onSend }) {
    return (
        <div className="pc-ask" role="group" aria-label={question}>
            <p className="pc-ask__question" role="alert">
                {question}
            </p>
            {answers.map((move) => (
                <button
                    key={move.label}
                    type="button"
                    className={move.command.approve ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'}
                    disabled={isSending}
                    onClick={() => onSend(move.command)}
                >
                    {move.label}
                </button>
            ))}
        </div>
    );
}

/**
 * Whose turn it is, or `prompt` in its place, Undo (`undo` is that move, or null) and the draw pile.
 * swap: the open Swap's move, which sent as it is keeps the hand, or null. swapCount: the cards picked for it.
 */
function TurnBar({ turnSeat, mySeat, players, undoRequest, deckCount, prompt, undo, swap, swapCount, isSending, onSend }) {
    let swapStep = null;
    if (swap) {
        swapStep = swapCount === 0 ? 'Pick cards to swap' : 'Now tap Confirm';
    }

    return (
        <div className="pc-turnbar" data-my-turn={turnSeat === mySeat ? '' : undefined} data-swapping={swap ? '' : undefined}>
            {prompt ?? (
                <div className="pc-turnbar__who" role="status" aria-live="polite">
                    <TurnWho turnSeat={turnSeat} mySeat={mySeat} players={players} undoRequest={undoRequest} swapStep={swapStep} />
                </div>
            )}
            {undo && (
                <button type="button" className="btn-ghost btn-sm pc-undo" disabled={isSending} onClick={() => onSend(undo.command)}>
                    Undo
                </button>
            )}
            {swap && (
                <button type="button" className="btn-ghost btn-sm pc-undo" disabled={isSending} onClick={() => onSend(swap.command)}>
                    Keep hand
                </button>
            )}
            <DeckPill count={deckCount} />
        </div>
    );
}

// --- Actions --------------------------------------------------------------------

function targetHint(targeting, deckCount, handCount) {
    const action = targeting.targets.get('action');
    if (!action) {
        return 'Tap a glowing pile. A discard ends your turn.';
    }
    if (deckCount === 0) {
        return 'You can play Swap, but the draw pile is empty.';
    }
    if (handCount === 1 && action.source.zoneId.startsWith('hand:')) {
        return 'Play on Action to empty and refill your hand.';
    }
    return 'Tap Action to choose cards to replace.';
}

/**
 * The line under the hand: what to do now, Cancel while a card is selected, End turn when allowed.
 * undoWaiting: who still has to answer about an undo, for the viewer who asked or approved, or null.
 */
function ActionBar({ targeting, deckCount, handCount, endTurn, isMyTurn, isSending, waitingFor, undoWaiting, onSend }) {
    if (!isMyTurn) {
        return (
            <div className="pc-actions">
                <span className="pc-actions__hint text-tx-2">{undoWaiting ?? waitingFor}</span>
            </div>
        );
    }

    if (targeting.selectedCardId !== null) {
        return (
            <div className="pc-actions">
                <span className="pc-actions__hint">{targetHint(targeting, deckCount, handCount)}</span>
                <button type="button" className="btn-ghost btn-sm" onClick={targeting.clear}>
                    Cancel
                </button>
            </div>
        );
    }

    if (endTurn) {
        return (
            <div className="pc-actions">
                <span className="pc-actions__hint">{undoWaiting ?? 'Nothing left to draw.'}</span>
                <button type="button" className="btn-primary btn-sm" disabled={isSending} onClick={() => onSend(endTurn.command)}>
                    End turn
                </button>
            </div>
        );
    }

    return (
        <div className="pc-actions">
            <span className="pc-actions__hint">
                {undoWaiting ?? 'Tap a card, then where it goes, or drag it there. Discard one to end your turn.'}
            </span>
        </div>
    );
}

/** What the action bar says while someone else plays, or once the match is over. */
function waitingText({ outcome, readOnly, turnSeat, players, mySeat, phase }) {
    if (outcome) {
        return 'The match is over.';
    }
    if (readOnly) {
        return 'Final table';
    }
    if (turnSeat === null) {
        return '';
    }
    if (phase === 'swap') {
        return `${nameOf(players, turnSeat, mySeat)} is choosing cards to swap…`;
    }
    return `${nameOf(players, turnSeat, mySeat)} is playing…`;
}

// --- Big moments ----------------------------------------------------------------

/** The screen edge glows for the whole of your turn: pulsing until you make a move, then calmly. */
function TurnGlow({ isCalm }) {
    return <div className="pc-turn-glow" data-calm={isCalm ? '' : undefined} aria-hidden="true" />;
}

/**
 * Everything that makes a noise about the state of the match: the viewer's turn (and a nudge when
 * they don't notice it), stocks running out, streaks, and how a request to take a play back ended.
 * Returns the callout to show now and the current run of stock cards.
 */
function useAnnouncements({ match, segment, seenCards, players, mySeat, isMyTurn, isBusy, activity }) {
    const { moment, add, drop } = useCallouts();
    const announce = (kind, shown) => add({ kind, moment: shown, holdMs: CALLOUT_MS[kind] });

    const turnStarts = useTurnStartCount(isMyTurn, match.commandCount === 0);
    useEffect(() => {
        if (turnStarts > 0) {
            announce(CALLOUT.TURN, turnMoment(turnStarts));
        }
        // Once per turn.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [turnStarts]);
    useEffect(() => {
        if (!isMyTurn) {
            drop(CALLOUT.TURN);
        }
    }, [isMyTurn, drop]);

    useTurnNudge(isMyTurn && !isBusy, activity, () => {
        announce(CALLOUT.TURN, turnMoment(`nudge-${Date.now()}`));
        playCuesFor([{ type: 'turnStarted', playerId: mySeat }], mySeat);
    });
    useTurnTitle(isMyTurn);

    useLowStock(match, mySeat, (alert) => announce(CALLOUT.LOW_STOCK, lowStockMoment(alert, players, mySeat)));
    const run = useStreak(match, mySeat, (reached) => announce(CALLOUT.STREAK, milestoneMoment(reached, players, mySeat)));
    // The view that comes with a request's ending has no request any more, and the event doesn't say what it was about.
    const lastRequestRef = useRef(null);
    lastRequestRef.current = match.view.undoRequest ?? lastRequestRef.current;
    useEffect(() => {
        const ending = undoEnding(segment);
        if (ending !== null) {
            const card = cardWord(seenCards.get(ending.cardId), match.view.definitions);
            const wasDiscard = lastRequestRef.current !== null && isAboutDiscard(lastRequestRef.current);
            announce(CALLOUT.UNDO, undoMoment(ending, { card, wasDiscard }, players, mySeat));
        }
        // Once per segment.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [segment]);

    return { moment, run };
}

function OutcomeBanner({ summary }) {
    const { variant, transition } = useMotionPreset('cinematic');
    return (
        <motion.section className="pc-outcome" role="status" variants={variant('pop')} initial="hidden" animate="shown" transition={transition}>
            <h2 className="pc-outcome__title" style={summary.isWin ? { color: 'var(--acc)' } : undefined}>
                {summary.title}
            </h2>
            <p className="pc-outcome__detail">{summary.detail}</p>
        </motion.section>
    );
}

// --- Hand -----------------------------------------------------------------------

/** The hand while its player picks the cards to swap. Confirm is on the Action pile, Keep hand in the turn bar. */
function SwapHand({ handProps, move, selected, isSending, onToggle }) {
    const { max, options } = move.picks[0];
    const cards = handProps.cards.map((card) => ({
        ...card,
        disabled: isSending
            || !options.includes(card.id)
            || (selected.length >= max && !selected.includes(card.id)),
    }));
    let hint = `Tap up to ${countCards(max)} to replace.`;
    if (selected.length > 0) {
        hint = `${selected.length} of ${max} chosen. Tap Confirm on the Action pile.`;
    }

    return (
        <>
            <div className="pc-hand">
                <Hand {...handProps} cards={cards} selected={selected} onSelect={onToggle} />
            </div>
            <div className="pc-actions">
                <span className="pc-actions__hint" role="status">{hint}</span>
            </div>
        </>
    );
}

/** isWaiting: a play is on its way, and the answer may bring new cards. */
function HandArea({
    cards, definitions, mySeat, inFlight, targeting, isMyTurn, isWaiting, isCompact,
    cardWidth, dragHandleProps, swap, swapChoice, isSending,
}) {
    const handProps = {
        cards: cards.map((card) => ({ id: card.id, face: faceOf(card, definitions) })),
        size: isCompact ? 'md' : 'lg',
        cardWidth,
        zoneId: handZoneId(mySeat),
        hiddenIds: inFlight,
    };
    if (swap) {
        return <SwapHand handProps={handProps} move={swap} selected={swapChoice.cardIds} isSending={isSending} onToggle={swapChoice.toggle} />;
    }

    // As high as a card, so nothing moves when the hand empties and fills again.
    const emptyHeight = (cardWidth ?? cardWidths[handProps.size]) * 1.4;
    return (
        <div className="pc-hand">
            <Hand
                {...handProps}
                selected={targeting.selectedCardId}
                onSelect={isMyTurn ? targeting.tapCard : undefined}
                dragHandleProps={dragHandleProps}
            />
            {cards.length === 0 && (
                <div className="pc-hand__empty" style={{ height: emptyHeight }}>
                    {!isWaiting && 'Your hand is empty'}
                </div>
            )}
        </div>
    );
}

// --- Table ----------------------------------------------------------------------

/** The face a flight shows: the card as last seen, or a back for a card this viewer can't see. */
function flightCard(flight, size, width, seenCards, definitions) {
    const card = flight.cardId === null ? null : seenCards.get(flight.cardId);
    const style = width ? { '--w': `${width}px` } : undefined;
    return <Card face={faceOf(card, definitions)} size={size} style={style} />;
}

/** The CSS variables playskip.css reads: the match's hand size and discard piles, and the desktop layout's sizes. */
function tableStyle({ handSize, discardPiles }, wide) {
    const style = { '--pc-hand-size': handSize, '--pc-discard-piles': discardPiles };
    if (wide) {
        style['--pc-build-w'] = `${wide.build}px`;
        style['--pc-opp-w'] = `${wide.opponent}px`;
    }
    return style;
}

/**
 * Dragging a card onto a glowing pile, alongside tap then tap: picking it up selects it, and
 * releasing it anywhere but a glowing pile drops the selection. Returns the drag and
 * dragHandleProps(cardId), which is undefined for a card that can't be played now.
 */
function useCardDragging(targeting, canPlay) {
    const drag = useCardDrag({
        onPickUp: targeting.pickUp,
        onDrop: targeting.dropOn,
    });

    function dragHandleProps(cardId) {
        if (!canPlay || !targeting.isSource(cardId)) {
            return undefined;
        }
        return drag.handleProps(cardId);
    }

    return { drag, dragHandleProps };
}

/** Tapping the bare table (not a card, pile or button) drops the selection (G1). */
function clearOnBackgroundTap(event, targeting) {
    const tappedControl = event.target.closest('button, [role="button"]');
    if (!tappedControl) {
        targeting.clear();
    }
}

function TableBody({ match, players, sendCommand, readOnly, onPlayedThrough }) {
    const view = match.view;
    const definitions = view.definitions;
    const mySeat = match.seat ?? players.find((player) => player.isMe)?.seat;
    const legalMoves = readOnly ? NO_MOVES : match.legalMoves ?? NO_MOVES;
    const outcome = match.outcome ?? view.outcome ?? null;
    const turnSeat = outcome ? null : view.turn?.playerId ?? null;
    // Not only whether there are moves: answering a request is one, and comes in another player's turn.
    const isMyTurn = turnSeat === mySeat && legalMoves.length > 0;
    const { undoRequest } = view;
    const hasAskedOrApproved = Boolean(undoRequest) && !undoRequest.waitingFor.includes(mySeat);
    const undoAnswers = legalMoves.filter((move) => move.command.type === 'answerUndo');
    const swap = sourcelessMove(legalMoves, 'finishSwap');
    const swapChoice = useSwapChoice(swap);
    const deckCount = countOf(view, 'deck');

    const seenCards = useSeenCards(view);
    const { send, play, onTheirWay, isSending } = useCommandSender(sendCommand, {
        legalMoves,
        onGoneBack: ({ source }) => {
            // The match can end with the card before it.
            if (!outcome) {
                toast.error(`The ${cardWord(seenCards.get(source.cardId), definitions)} can't go there now`);
            }
        },
    });
    // The viewer's own cards and the shared piles are drawn with the plays on their way made, and the rest
    // of the table as the server last sent it.
    const shown = useMemo(() => withPlays(view, onTheirWay), [view, onTheirWay]);
    const actionPile = shown.zones.action;
    const moves = useMemo(() => movesToOffer(legalMoves, onTheirWay, shown, mySeat), [legalMoves, onTheirWay, shown, mySeat]);
    // Nobody can tell what a button's command leaves to play, so nothing can be played until its answer.
    const isLocked = isSending && onTheirWay.length === 0;
    const targeting = useTargeting(moves, play, isLocked);
    const { drag, dragHandleProps } = useCardDragging(targeting, isMyTurn && !isLocked);
    const opponents = readOpponents(view, players, mySeat);
    const board = readOwnBoard(shown, mySeat);
    const discardPiles = board.discards.length;
    const hasManyPiles = discardPiles > USUAL_DISCARD_PILES;
    // What the hand is filled to: how many cards are in it changes with every play.
    const handSize = view.settings?.handSize;
    const hasBigHand = handSize > USUAL_HAND_SIZE;
    const wide = useWideLayout(opponents.length, discardPiles, Boolean(actionPile));
    const segment = useEventSegments(match, onPlayedThrough, onTheirWay);
    const bursts = useClearBursts(segment);
    usePlaySkipCues(segment, mySeat);
    const inFlight = useFlights(segment, targeting.tapFlight, {
        perPlayerKinds: PER_PLAYER_KINDS,
        isBigMoment,
        renderCard: (flight, size) => flightCard(flight, size, wide?.flight, seenCards, definitions),
        cardWidth: wide?.flight,
    });
    const hasMoved = useHasMoved(isMyTurn, match.commandCount);
    const { moment, run } = useAnnouncements({
        match,
        segment,
        seenCards,
        players,
        mySeat,
        isMyTurn,
        // Holding a card or waiting for the server or for an answer is not forgetting to play.
        isBusy: isSending || drag.dragging !== null || hasAskedOrApproved || Boolean(swap),
        activity: `${match.commandCount}:${targeting.selectedCardId}`,
    });
    const isCompact = useMediaQuery(COMPACT_QUERY);
    // Over both columns, except in the viewer's own turn, when it may not move the piles.
    const isPromptOnTop = isCompact && turnSeat !== mySeat;
    const { reduced } = useMotionPreset();

    const selectedCard = seenCards.get(targeting.selectedCardId) ?? null;
    const summary = outcomeSummary(outcome, players, mySeat);
    // Two lines at most: a third, of long names, would push the hand up.
    const undoWaiting = hasAskedOrApproved ? <span className="line-clamp-2">{undoWaitingText(undoRequest, players, mySeat, turnSeat)}</span> : null;
    let swapConfirm = null;
    if (swap) {
        swapConfirm = {
            count: swapChoice.cardIds.length,
            isSending,
            onConfirm: () => send({ ...swap.command, cardIds: swapChoice.cardIds }),
        };
    }
    let prompt = null;
    if (undoAnswers.length > 0) {
        const question = undoQuestion(undoRequest, players, mySeat, definitions);
        prompt = <UndoPrompt question={question} answers={undoAnswers} isSending={isSending} onSend={send} />;
    }

    return (
        <div
            className="pc-table"
            data-wide={wide ? '' : undefined}
            data-actions={actionPile ? '' : undefined}
            data-stacked={wide?.isStacked ? '' : undefined}
            data-big-hand={hasBigHand ? '' : undefined}
            data-many-piles={hasManyPiles ? '' : undefined}
            data-reduced={reduced ? '' : undefined}
            data-choosing={targeting.selectedCardId === null ? undefined : ''}
            style={tableStyle({ handSize, discardPiles }, wide)}
            onClick={(event) => clearOnBackgroundTap(event, targeting)}
        >
            {isMyTurn && <TurnGlow isCalm={hasMoved || targeting.selectedCardId !== null} />}
            <FullScreenMoment moment={outcome ? null : moment} />
            {isPromptOnTop && prompt}
            <div className="pc-left">
                <OpponentStrip
                    opponents={opponents}
                    turnSeat={turnSeat}
                    definitions={definitions}
                    inFlight={inFlight}
                    run={run}
                    hasManyPiles={hasManyPiles}
                    wideCardWidth={wide?.opponent ?? null}
                />
                {summary ? (
                    <OutcomeBanner summary={summary} />
                ) : (
                    <TurnBar
                        turnSeat={turnSeat}
                        mySeat={mySeat}
                        players={players}
                        undoRequest={hasAskedOrApproved ? undoRequest : null}
                        deckCount={deckCount}
                        prompt={isPromptOnTop ? null : prompt}
                        undo={sourcelessMove(legalMoves, 'askUndo')}
                        swap={swap}
                        swapCount={swapChoice.cardIds.length}
                        isSending={isSending}
                        onSend={send}
                    />
                )}
                <BuildRow
                    piles={readBuildPiles(shown)}
                    actionPile={actionPile}
                    definitions={definitions}
                    inFlight={inFlight}
                    targets={targeting.targets}
                    selectedCard={selectedCard}
                    bursts={bursts}
                    onTapTarget={targeting.tapPlace}
                    swapConfirm={swapConfirm}
                />
            </div>
            <div className="pc-right" data-my-turn={isMyTurn ? '' : undefined}>
                <OwnBoard board={board} mySeat={mySeat} run={run} definitions={definitions} inFlight={inFlight} targeting={targeting} dragHandleProps={dragHandleProps} />
                <HandArea
                    cards={board.hand}
                    definitions={definitions}
                    mySeat={mySeat}
                    inFlight={inFlight}
                    targeting={targeting}
                    isMyTurn={isMyTurn}
                    isWaiting={onTheirWay.length > 0}
                    isCompact={isCompact}
                    cardWidth={wide?.hand}
                    dragHandleProps={dragHandleProps}
                    swap={swap}
                    swapChoice={swapChoice}
                    isSending={isSending}
                />
                {!swap && (
                    <ActionBar
                        targeting={targeting}
                        deckCount={deckCount}
                        handCount={board.hand.length}
                        endTurn={sourcelessMove(legalMoves, 'endTurn')}
                        isMyTurn={isMyTurn}
                        isSending={isSending}
                        waitingFor={waitingText({ outcome, readOnly, turnSeat, players, mySeat, phase: view.turn?.phase })}
                        undoWaiting={undoWaiting}
                        onSend={send}
                    />
                )}
            </div>
            <DragGhost
                drag={drag}
                renderCard={(cardId, style) => <Card face={faceOf(seenCards.get(cardId), definitions)} size="md" style={style} />}
            />
        </div>
    );
}

export function PlaySkipTable(props) {
    return (
        <ZoneTransitionProvider>
            <TableBody {...props} />
        </ZoneTransitionProvider>
    );
}
