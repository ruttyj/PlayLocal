// PlayDeal's table (C1 option A "stacked bands"): opponents, the centre, any open request, the
// viewer's districts and bank, the action bar and the hand, in that order down a portrait
// phone; side by side in landscape and on desktop (playdeal.css).
//
// Everything the player can do comes from match.legalMoves: cards that are a move's source can
// be selected, then that move's places glow (G1). Moves with picks open a sheet (C2), and the
// request waiting on the viewer opens the request sheet. Nothing here decides what is legal.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DragGhost, ZoneTransitionProvider, useCardDrag, useMediaQuery, useZoneTransitions } from '@play/ui-kit';
import { indexCards } from './model/cards.js';
import { isCinematicBatch } from './model/narrate.js';
import { opponentsInTurnOrder, playerOf, requestsWaitingOn, turnInfo } from './model/table.js';
import { answersFor, cardKey, moveOfType } from './model/targeting.js';
import { rentSendLabel, CardInspector, LogSheet, PicksSheet, RequestSheet } from './components/Sheets.jsx';
import { ActionBar } from './components/ActionBar.jsx';
import { Centre } from './components/Centre.jsx';
import { HandFan } from './components/HandFan.jsx';
import { MyTable } from './components/MyTable.jsx';
import { Opponents } from './components/Opponents.jsx';
import { PlayDealMoment, RequestBanner } from './components/Overlays.jsx';
import { PdCard } from './components/PdCard.jsx';
import { TableContext } from './components/TableContext.js';
import { useCommandSender, useTableInput } from './useTableInput.js';
import { useTableStory } from './useTableStory.js';
import './playdeal.css';

const UNKNOWN_PLAYER = { name: 'Player', color: '#6d6a7c', online: false };

// --- Players ---------------------------------------------------------------------

/** infoOf(seat) -> { name, color, online } and nameOf(seat) -> 'Mia' ('You' for the viewer). */
function usePlayerNames(players, viewerId) {
    return useMemo(() => {
        const bySeat = new Map();
        for (const player of players ?? []) {
            bySeat.set(player.seat, player);
        }

        const infoOf = (seat) => bySeat.get(seat) ?? { ...UNKNOWN_PLAYER, name: `Player ${seat}` };
        const nameOf = (seat) => {
            if (seat === viewerId) {
                return 'You';
            }
            return infoOf(seat).name;
        };
        return { infoOf, nameOf };
    }, [players, viewerId]);
}

// --- Layout helpers --------------------------------------------------------------

/** Opponents whose cards or sets are glowing targets open by themselves (C2 option C). */
function opponentsWithTargets(step, viewerId) {
    const ids = new Set();
    for (const spot of step.targetSpots.values()) {
        const isOnTheirTable = spot.cardId !== undefined || spot.zoneId !== undefined;
        if (spot.playerId !== undefined && spot.playerId !== viewerId && isOnTheirTable) {
            ids.add(spot.playerId);
        }
    }
    return ids;
}

function useOpenOpponents(step, viewerId) {
    const [manual, setManual] = useState(() => new Set());
    const auto = opponentsWithTargets(step, viewerId);
    const openIds = new Set([...manual, ...auto]);

    function toggle(playerId) {
        setManual((current) => {
            const next = new Set(current);
            if (next.has(playerId)) {
                next.delete(playerId);
            } else {
                next.add(playerId);
            }
            return next;
        });
    }
    return { openIds, toggle };
}

// --- Sheets that open by themselves ------------------------------------------------

// The request sheet opens for each new request (or Nope) waiting on the viewer; closing it
// only hides it until the request changes, and the banner's Answer opens it again.
function useRequestSheet(request) {
    const [closedKey, setClosedKey] = useState(null);
    let key = null;
    if (request) {
        key = `${request.id}:${request.noChain.length}`;
    }
    return {
        isOpen: key !== null && closedKey !== key,
        close: () => setClosedKey(key),
        reopen: () => setClosedKey(null),
    };
}

/** A Sheet onOpenChange for one of these self-opening sheets. */
function openChangeFor(sheet) {
    return (open) => {
        if (open) {
            sheet.reopen();
        } else {
            sheet.close();
        }
    };
}

function useDiscardSheet(discardMove) {
    const [isClosed, setIsClosed] = useState(false);
    useEffect(() => {
        if (!discardMove) {
            setIsClosed(false);
        }
    }, [discardMove]);
    return {
        isOpen: Boolean(discardMove) && !isClosed,
        close: () => setIsClosed(true),
        reopen: () => setIsClosed(false),
    };
}

// --- Turn buttons ------------------------------------------------------------------

function turnButtons({ moves, turn, input, discardSheet }) {
    const buttons = [];
    const drawMove = moveOfType(moves, 'drawCards');
    const discardMove = moveOfType(moves, 'discard');
    const endTurnMove = moveOfType(moves, 'endTurn');
    if (drawMove) {
        buttons.push({ label: 'Draw', primary: true, onClick: () => input.sendMove(drawMove.command) });
    }
    if (discardMove) {
        buttons.push({ label: 'Discard', primary: true, onClick: discardSheet.reopen });
    }
    if (endTurnMove) {
        const isOutOfPlays = turn?.playsLeft === 0;
        buttons.push({ label: 'End turn', primary: isOutOfPlays, onClick: () => input.sendMove(endTurnMove.command) });
    }
    return buttons;
}

// --- Dragging ------------------------------------------------------------------------

/**
 * Dragging a hand card onto a glowing place, alongside tap then tap (G1). Returns the drag and
 * dragHandleProps(card), which is undefined for a card that can't be picked up now.
 */
function useHandDrag(input) {
    const drag = useCardDrag({
        onPickUp: (cardId) => input.pickUp(cardKey(cardId)),
        onDrop: (dropKey) => input.dropOn(dropKey),
    });

    function dragHandleProps(card) {
        if (!input.canDrag(cardKey(card.id))) {
            return undefined;
        }
        return drag.handleProps(card.id);
    }

    return { drag, dragHandleProps };
}

function renderDraggedCard(ctx, cardId, style) {
    const card = ctx.cards.get(cardId)?.card ?? null;
    return <PdCard view={ctx.view} card={card} size="md" style={style} />;
}

// --- Table ---------------------------------------------------------------------------

function TableBody({ match, players, sendCommand, readOnly, onPlayedThrough }) {
    const view = match.view;
    const viewerId = match.seat;
    const moves = useMemo(() => {
        if (readOnly) {
            return [];
        }
        return match.legalMoves ?? [];
    }, [match.legalMoves, readOnly]);

    const { infoOf, nameOf } = usePlayerNames(players, viewerId);
    const ctx = useMemo(() => ({ view, cards: indexCards(view), nameOf, viewerId }), [view, nameOf, viewerId]);
    const { send, isSending } = useCommandSender(sendCommand);
    const input = useTableInput({ moves, ctx, send });
    const { drag, dragHandleProps } = useHandDrag(input);
    const story = useTableStory(match, ctx, onPlayedThrough);
    const [isLogOpen, setIsLogOpen] = useState(false);
    const isTall = useMediaQuery('(min-height: 760px)');

    const renderFlight = useCallback(
        (flight, size) => <PdCard view={view} card={ctx.cards.get(flight.cardId)?.card ?? null} size={size} />,
        [view, ctx],
    );
    const { inFlight } = useZoneTransitions(match.events, {
        perPlayerKinds: ['hand', 'bank'],
        isBigMoment: isCinematicBatch,
        renderCard: renderFlight,
    });

    const turn = turnInfo(view);
    const me = playerOf(view, viewerId);
    const waiting = requestsWaitingOn(view, viewerId)[0] ?? null;
    let answers = null;
    if (waiting) {
        answers = answersFor(moves, waiting.id);
    }
    const requestSheet = useRequestSheet(answers ? waiting : null);
    const discardMove = moveOfType(moves, 'discard');
    const discardSheet = useDiscardSheet(discardMove);
    const opponents = useOpenOpponents(input.step, viewerId);
    const isMyActionPhase = turn?.playerId === viewerId && turn?.phase === 'action';

    // Cards still flying in are drawn once they land (a flight that never runs ends on a timer).
    const table = { ctx, input, hiddenIds: inFlight, moves, isSending };

    function handCardState(card) {
        const state = input.stateOf(cardKey(card.id));
        return {
            selected: state.selected,
            targetable: state.targetable,
            dimmed: isMyActionPhase && !state.isSource && !input.hasSelection,
        };
    }

    return (
        <TableContext.Provider value={table}>
            <div className="pd-table">
                <div className="pd-table__them">
                    <Opponents
                        opponents={opponentsInTurnOrder(view, viewerId)}
                        infoOf={infoOf}
                        turnPlayerId={turn?.playerId}
                        openIds={opponents.openIds}
                        onToggle={opponents.toggle}
                    />
                    <Centre
                        drawMove={moveOfType(moves, 'drawCards')}
                        onDraw={() => input.sendMove(moveOfType(moves, 'drawCards').command)}
                        lastLine={story.lines[story.lines.length - 1]}
                        onOpenLog={() => setIsLogOpen(true)}
                    />
                    <RequestBanner isSheetOpen={requestSheet.isOpen} onAnswer={requestSheet.reopen} />
                </div>

                <div className="pd-table__me">
                    {me && <MyTable player={me} />}
                    <div className="pd-dock">
                        <ActionBar turn={turn} turnPlayer={turn ? infoOf(turn.playerId) : null} buttons={turnButtons({ moves, turn, input, discardSheet })} />
                        <HandFan
                            view={view}
                            cards={view.hand}
                            size={isTall ? 'lg' : 'md'}
                            zoneId={`hand:${viewerId}`}
                            stateOf={handCardState}
                            onTap={(card) => input.tap(cardKey(card.id), () => input.inspect(card))}
                            hiddenIds={inFlight}
                            dragHandleProps={dragHandleProps}
                        />
                    </div>
                </div>
            </div>
            <DragGhost drag={drag} renderCard={(cardId, style) => renderDraggedCard(ctx, cardId, style)} />

            {!readOnly && (
                <>
                    <RequestSheet
                        open={requestSheet.isOpen}
                        onOpenChange={openChangeFor(requestSheet)}
                        request={answers ? waiting : null}
                        answers={answers}
                    />
                    <PicksSheet
                        open={discardSheet.isOpen}
                        onOpenChange={openChangeFor(discardSheet)}
                        move={discardMove}
                        title="Too many cards"
                        description={`Keep ${view.settings.maxHandSize} or fewer: pick the cards to discard.`}
                        sendLabel={(picked) => `Discard ${picked.length}`}
                    />
                    <PicksSheet
                        open={Boolean(input.picking)}
                        onOpenChange={(open) => !open && input.clear()}
                        move={input.picking}
                        title="Add Rent Hikes?"
                        description="Each one doubles the rent and uses a play."
                        sendLabel={(picked) => rentSendLabel(ctx, input.picking, picked)}
                    />
                </>
            )}
            <CardInspector card={input.inspected} onClose={() => input.inspect(null)} />
            <LogSheet open={isLogOpen} onOpenChange={setIsLogOpen} lines={story.lines} />
            <PlayDealMoment moment={story.moment} />
        </TableContext.Provider>
    );
}

/**
 * The plugin Table contract: { match, room, players, me, sendCommand, readOnly, onPlayedThrough }.
 * onPlayedThrough is called once each update's moments have played (the last one is the win).
 */
export function PlayDealTable(props) {
    return (
        <ZoneTransitionProvider>
            <TableBody {...props} />
        </ZoneTransitionProvider>
    );
}
