// PlaySkip's table (D1 option A "Builds in the middle", G1 option B "select, then tap where it
// goes"). Everything a player can do comes from the server's legalMoves: a card is selectable
// when a move starts with it, and the places those moves go glow. Card flights come from the
// cardMoved events (F1), with the cinematic timing when a pile reaches 12 and clears.
//
// Plugin Table contract: { match, room, players, me, sendCommand, readOnly, onPlayedThrough },
// where match is this seat's MatchUpdate { seat, events, view, legalMoves, outcome, ... } and
// players are [{ seat, playerId, name, color, online, isMe }].
import { motion } from 'framer-motion';
import {
    Avatar,
    Card,
    DragGhost,
    Hand,
    ZoneTransitionProvider,
    useCardDrag,
    useMediaQuery,
    useMotionPreset,
    useZoneAnchor,
    useZoneTransitions,
} from '@play/ui-kit';
import { faceOf, isWildCard } from './faces.js';
import { isBigMoment } from './events.js';
import {
    useClearBursts,
    useCommandSender,
    useEventSegments,
    usePlaySkipCues,
    useSeenCards,
    useTargeting,
    useTurnStartCount,
} from './hooks.js';
import { countOf, handZoneId, nameOf, outcomeSummary, readBuildPiles, readOpponents, readOwnBoard } from './tableModel.js';
import { sourcelessMove } from './targeting.js';
import { OpponentStrip } from './Opponents.jsx';
import { BuildRow } from './BuildPiles.jsx';
import { OwnBoard } from './OwnBoard.jsx';
import './playskip.css';

const NO_MOVES = [];
// Moves into a zone this screen doesn't draw (another player's hand) fly to that player's seat.
const PER_PLAYER_KINDS = ['hand', 'stock', 'discard'];
const COMPACT_QUERY = '(orientation: landscape) and (max-height: 520px)';

// --- Turn bar -------------------------------------------------------------------

function DeckPill({ count }) {
    const anchorRef = useZoneAnchor('deck');
    return (
        <span ref={anchorRef} className="pill pc-deck" aria-label={`Draw pile, ${count} cards`}>
            <span className="pc-deck__back" aria-hidden="true" />
            Draw {count}
        </span>
    );
}

function TurnWho({ turnSeat, mySeat, players }) {
    if (turnSeat === null) {
        return <span className="text-tx-2">Match over</span>;
    }
    if (turnSeat === mySeat) {
        return <span className="pill-acc">Your turn</span>;
    }

    const player = players.find((candidate) => candidate.seat === turnSeat);
    return (
        <>
            <Avatar name={player?.name ?? '?'} color={player?.color} size="sm" />
            <span>{nameOf(players, turnSeat, mySeat)}&apos;s turn</span>
        </>
    );
}

function TurnBar({ turnSeat, mySeat, players, deckCount }) {
    return (
        <div className="pc-turnbar">
            <div className="pc-turnbar__who" role="status" aria-live="polite">
                <TurnWho turnSeat={turnSeat} mySeat={mySeat} players={players} />
            </div>
            <DeckPill count={deckCount} />
        </div>
    );
}

// --- Actions --------------------------------------------------------------------

/** The line under the hand: what to do now, Cancel while a card is selected, End turn when allowed. */
function ActionBar({ targeting, endTurn, isMyTurn, isSending, waitingFor, onSend }) {
    if (!isMyTurn) {
        return (
            <div className="pc-actions">
                <span className="pc-actions__hint text-tx-2">{waitingFor}</span>
            </div>
        );
    }

    if (targeting.selectedCardId !== null) {
        return (
            <div className="pc-actions">
                <span className="pc-actions__hint">Tap a glowing pile. A discard ends your turn.</span>
                <button type="button" className="btn-ghost btn-sm" onClick={targeting.clear}>
                    Cancel
                </button>
            </div>
        );
    }

    if (endTurn) {
        return (
            <div className="pc-actions">
                <span className="pc-actions__hint">Nothing left to draw.</span>
                <button type="button" className="btn-primary btn-sm" disabled={isSending} onClick={() => onSend(endTurn.command)}>
                    End turn
                </button>
            </div>
        );
    }

    return (
        <div className="pc-actions">
            <span className="pc-actions__hint">Tap a card, then where it goes, or drag it there. Discard one to end your turn.</span>
        </div>
    );
}

/** What the action bar says while someone else plays, or once the match is over. */
function waitingText({ outcome, readOnly, turnSeat, players, mySeat }) {
    if (outcome) {
        return 'The match is over.';
    }
    if (readOnly) {
        return 'Final table';
    }
    if (turnSeat === null) {
        return '';
    }
    return `${nameOf(players, turnSeat, mySeat)} is playing…`;
}

// --- Big moments ----------------------------------------------------------------

/** The screen edge glows once when your turn starts (F1 turn indicator). */
function TurnGlow() {
    return (
        <motion.div
            className="pc-turn-glow"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0] }}
            transition={{ duration: 1.2, times: [0, 0.25, 1], ease: 'easeOut' }}
        />
    );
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

function HandArea({ cards, definitions, mySeat, inFlight, targeting, isMyTurn, isCompact, dragHandleProps }) {
    const handCards = cards.map((card) => ({ id: card.id, face: faceOf(card, definitions) }));
    return (
        <div className="pc-hand">
            <Hand
                cards={handCards}
                selected={targeting.selectedCardId}
                onSelect={isMyTurn ? targeting.tapCard : undefined}
                size={isCompact ? 'md' : 'lg'}
                zoneId={handZoneId(mySeat)}
                hiddenIds={inFlight}
                dragHandleProps={dragHandleProps}
            />
            {cards.length === 0 && <div className="pc-hand__empty">Your hand is empty</div>}
        </div>
    );
}

// --- Table ----------------------------------------------------------------------

/** The face a flight shows: the card as last seen, or a back for a card this viewer can't see. */
function flightCard(flight, size, seenCards, definitions) {
    const card = flight.cardId === null ? null : seenCards.get(flight.cardId);
    return <Card face={faceOf(card, definitions)} size={size} />;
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
    const isMyTurn = legalMoves.length > 0;

    const { send, isSending } = useCommandSender(sendCommand);
    const targeting = useTargeting(legalMoves, send, isSending);
    const { drag, dragHandleProps } = useCardDragging(targeting, isMyTurn && !isSending);
    const seenCards = useSeenCards(view);
    const segment = useEventSegments(match, onPlayedThrough);
    const bursts = useClearBursts(segment);
    usePlaySkipCues(segment, mySeat);
    const { inFlight } = useZoneTransitions(segment, {
        perPlayerKinds: PER_PLAYER_KINDS,
        isBigMoment,
        renderCard: (flight, size) => flightCard(flight, size, seenCards, definitions),
    });
    const turnStarts = useTurnStartCount(isMyTurn);
    const isCompact = useMediaQuery(COMPACT_QUERY);
    const { reduced } = useMotionPreset();

    const board = readOwnBoard(view, mySeat);
    const selectedCard = seenCards.get(targeting.selectedCardId) ?? null;
    const summary = outcomeSummary(outcome, players, mySeat);

    return (
        <div className="pc-table" onClick={(event) => clearOnBackgroundTap(event, targeting)}>
            {turnStarts > 0 && !reduced && <TurnGlow key={turnStarts} />}
            <div className="pc-left">
                <OpponentStrip opponents={readOpponents(view, players, mySeat)} turnSeat={turnSeat} definitions={definitions} inFlight={inFlight} />
                {summary ? (
                    <OutcomeBanner summary={summary} />
                ) : (
                    <TurnBar turnSeat={turnSeat} mySeat={mySeat} players={players} deckCount={countOf(view, 'deck')} />
                )}
                <BuildRow
                    piles={readBuildPiles(view)}
                    definitions={definitions}
                    inFlight={inFlight}
                    targets={targeting.targets}
                    selectedIsWild={Boolean(selectedCard) && isWildCard(selectedCard, definitions)}
                    bursts={bursts}
                    onTapTarget={targeting.tapZone}
                />
            </div>
            <div className="pc-right">
                <OwnBoard board={board} definitions={definitions} inFlight={inFlight} targeting={targeting} dragHandleProps={dragHandleProps} />
                <HandArea
                    cards={board.hand}
                    definitions={definitions}
                    mySeat={mySeat}
                    inFlight={inFlight}
                    targeting={targeting}
                    isMyTurn={isMyTurn}
                    isCompact={isCompact}
                    dragHandleProps={dragHandleProps}
                />
                <ActionBar
                    targeting={targeting}
                    endTurn={sourcelessMove(legalMoves, 'endTurn')}
                    isMyTurn={isMyTurn}
                    isSending={isSending}
                    waitingFor={waitingText({ outcome, readOnly, turnSeat, players, mySeat })}
                    onSend={send}
                />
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
