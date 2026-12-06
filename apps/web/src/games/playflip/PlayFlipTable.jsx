// The PlayFlip table (E1 option A "Everyone's line"): the round header with the deck and discard
// pile, one compact line per opponent, your line big at the bottom, and Stay / Hit under your
// thumb. Updates are played back a beat at a time (usePlayback) so draws fly in one by one and
// a bust or Lucky Seven gets its moment; every control comes from legalMoves.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Pile, ZoneTransitionProvider, useIsMotionReduced, useZoneTransitions } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { faceForKey } from './faces.jsx';
import {
    bustRisk,
    collectCardKeys,
    controlsFrom,
    lineCardsOf,
    lineStatus,
    opponentOrder,
    roundSummaryFrom,
    standingsFromView,
    wireCommand,
} from './model.js';
import { describeDraw, describeStep } from './moments.js';
import { usePlayback } from './usePlayback.js';
import { MyLine, OpponentLine } from './PlayerLines.jsx';
import { ActionBar } from './ActionBar.jsx';
import { PlayFlipBanner, PlayFlipCinema, PlayFlipDrawReveal } from './Moments.jsx';
import { RoundBoard, RoundSummarySheet } from './RoundSummary.jsx';
import { renderFlightCard } from './LineCards.jsx';
import './playflip.css';

const NO_EVENTS = [];

// Up to three opponents get small cards; from four, extra-small so eight lines fit a phone.
const ROOMY_OPPONENT_COUNT = 3;

// --- Helpers ------------------------------------------------------------------------

/** 'Mia', or 'You' / 'you' for the viewer. players: the room's players (seat = game player id). */
function makeNameOf(players, me) {
    return (playerId, { lower = false } = {}) => {
        if (playerId === me) {
            return lower ? 'you' : 'You';
        }
        return players.find((player) => player.seat === playerId)?.name ?? `Seat ${playerId}`;
    };
}

/**
 * The cards to draw in a player's line: the view's, or while a finished round is still being
 * played back (the view has dealt the next one already), that round's final line.
 */
function shownLineCards(view, finishing, playerId) {
    if (finishing) {
        return finishing.lines[playerId] ?? [];
    }
    return lineCardsOf(view, playerId);
}

// The shell's sendCommand plays the refusal cue itself; the table shows the server's reason.
function useCommandSender(sendCommand) {
    const [isSending, setIsSending] = useState(false);

    const send = useCallback(
        async (move) => {
            setIsSending(true);
            try {
                await sendCommand(wireCommand(move.command));
            } catch (error) {
                toast.error(errorMessage(error));
            } finally {
                setIsSending(false);
            }
        },
        [sendCommand],
    );

    return { send, isSending };
}

/** H to hit and S to stay on a keyboard. */
function useHitStayKeys(controls, send, isSending) {
    useEffect(() => {
        function onKeyDown(event) {
            const isTyping = event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable]');
            if (isTyping || event.repeat || event.metaKey || event.ctrlKey || event.altKey || isSending) {
                return;
            }
            const key = event.key.toLowerCase();
            if (key === 'h' && controls.hit) {
                send(controls.hit);
            } else if (key === 's' && controls.stay) {
                send(controls.stay);
            }
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [controls, send, isSending]);
}

/** The player picked for an open choice; cleared when a new choice opens. */
function usePickedTarget(choice) {
    const [picked, setPicked] = useState(null);
    const requestKey = choice ? choice.targets[0]?.move.requestId ?? choice.cardId : null;
    useEffect(() => {
        setPicked(null);
    }, [requestKey]);
    return [picked, setPicked];
}

// --- Header ---------------------------------------------------------------------------

/** props: view, nameOf, finishing (the round still being played back, or null) */
function TableHeader({ view, nameOf, finishing }) {
    const discard = view.zones.discard?.cards ?? [];
    const discardTop = discard[discard.length - 1];
    let discardFace;
    if (discardTop) {
        discardFace = faceForKey(discardTop.key, view.definitions);
    }
    let round = view.round;
    if (finishing) {
        round = { number: finishing.round, dealerId: finishing.dealerId };
    }

    return (
        <header className="pf-header flex items-center gap-3">
            <div className="min-w-0 flex-1">
                <div className="display text-[26px] leading-none">Round {round.number}</div>
                <div className="mt-1 flex items-center gap-1.5 text-xs text-tx-2">
                    <span>First to {view.options.targetScore}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">Dealer {nameOf(round.dealerId)}</span>
                </div>
            </div>
            <Pile zoneId="deck" top={null} count={view.zones.deck.count} size="xs" showCount label="Deck" />
            <Pile zoneId="discard" top={discardFace} count={view.zones.discard.count} size="xs" showCount label="Discard" emptyLabel="" />
        </header>
    );
}

// --- Lines --------------------------------------------------------------------------------

// While you choose, the players you may pick glow and take a tap; the rest dim. Until you have
// picked someone, the pickable lines pulse to show that picking is what the game waits on.
function choiceTargetFor(playerId, { controls, picked, setPicked }) {
    if (!controls.choice) {
        return undefined;
    }
    const isTargetable = controls.choice.targets.some((candidate) => candidate.playerId === playerId);
    const isPulsing = isTargetable && picked === null;
    return { isTargetable, isPicked: picked === playerId, isPulsing, isDimmed: !isTargetable, onPick: () => setPicked(playerId) };
}

/**
 * The props for one player's line (OpponentLine / MyLine).
 * context: { view, viewerId, players, playback, controls, picked, setPicked, moment }
 */
function buildLineProps(viewPlayer, context) {
    const { view, viewerId, players, playback, moment } = context;
    const playerId = viewPlayer.playerId;
    const record = playback.shown(viewPlayer);
    // Nobody's turn shows while the last round plays out: the view's turn is the next round's.
    let waitingOnId = view.choice?.chooserId ?? view.round.turnPlayerId;
    if (playback.finishing) {
        waitingOnId = null;
    }
    let lineMoment;
    if (moment?.line?.playerId === playerId) {
        lineMoment = moment.line.effect;
    }

    return {
        player: players.find((candidate) => candidate.seat === playerId) ?? { name: `Seat ${playerId}`, online: true },
        record,
        status: lineStatus(record, view, playerId === viewerId),
        cards: shownLineCards(view, playback.finishing, playerId),
        definitions: view.definitions,
        hidden: playback.hidden,
        isTurn: waitingOnId === playerId && view.phase !== null,
        target: choiceTargetFor(playerId, context),
        moment: lineMoment,
        sourceCardId: view.choice?.cardId ?? null,
        targetScore: view.options.targetScore,
    };
}

// --- Live table -------------------------------------------------------------------------

function LiveTable({ match, players, sendCommand, onPlayedThrough }) {
    const view = match.view;
    const viewerId = match.seat;
    const reduced = useIsMotionReduced();
    const playback = usePlayback(match, { reduced, viewerId, onPlayedThrough });
    const controls = useMemo(() => controlsFrom(match.legalMoves), [match.legalMoves]);
    const [picked, setPicked] = usePickedTarget(controls.choice);
    const { send, isSending } = useCommandSender(sendCommand);
    useHitStayKeys(controls, send, isSending);

    const nameOf = useMemo(() => makeNameOf(players, viewerId), [players, viewerId]);
    const current = playback.current;

    // Flights for the beat being played; a drawn card lands in its own (still hidden) slot.
    useZoneTransitions(current?.flightEvents ?? NO_EVENTS, {
        perPlayerKinds: ['line'],
        isBigMoment: () => Boolean(current?.tripleDraw) || current?.moment?.type === 'luckySeven',
        renderCard: (flight, size) => renderFlightCard(flight, size, { cardKeys: playback.cardKeys, definitions: view.definitions }),
    });

    const describeContext = {
        nameOf,
        viewerId,
        cardKeys: playback.cardKeys,
        definitions: view.definitions,
        luckySevenBonus: view.options.luckySevenBonus,
    };
    const moment = describeStep(current, describeContext);
    const draw = describeDraw(current, describeContext);
    // The big drawn card plays a bust or a Lucky Seven itself, so the full-screen moment only
    // shows when it isn't up (reduced motion, someone else's draw, or a moment that isn't a draw's).
    let cinemaKind = moment?.cinema;
    if (draw && !reduced) {
        cinemaKind = undefined;
    }

    const lineContext = { view, viewerId, players, playback, controls, picked, setPicked, moment };
    const lineProps = (viewPlayer) => buildLineProps(viewPlayer, lineContext);

    const opponentIds = opponentOrder(view.players, viewerId);
    const cardSize = opponentIds.length <= ROOMY_OPPONENT_COUNT ? 'sm' : 'xs';
    const myViewPlayer = view.players.find((player) => player.playerId === viewerId) ?? null;
    let myProps = null;
    let risk = null;
    if (myViewPlayer) {
        myProps = lineProps(myViewPlayer);
        // Shown once your line has caught up with the view, and only when a repeat is possible.
        const isMyLineSettled = myProps.record === myViewPlayer;
        if (isMyLineSettled && myViewPlayer.numberCount > 0 && !playback.finishing) {
            risk = bustRisk(view, viewerId);
        }
    }

    return (
        <div className="pf-table" data-reduced={reduced ? '' : undefined}>
            <TableHeader view={view} nameOf={nameOf} finishing={playback.finishing} />

            <div className="pf-opponents flex flex-col gap-1.5">
                {opponentIds.map((playerId) => {
                    const viewPlayer = view.players.find((player) => player.playerId === playerId);
                    return <OpponentLine key={playerId} cardSize={cardSize} {...lineProps(viewPlayer)} />;
                })}
            </div>

            <div className="flex-1" />

            <div className="pf-mine">
                {myProps && <MyLine {...myProps} risk={risk} />}
                <ActionBar
                    controls={controls}
                    view={view}
                    me={viewerId}
                    myRecord={myProps?.record}
                    nameOf={nameOf}
                    picked={picked}
                    onPick={setPicked}
                    onSend={send}
                    isSending={isSending}
                    cardKeys={playback.cardKeys}
                />
            </div>

            <PlayFlipBanner stepKey={current?.seq} moment={moment} definitions={view.definitions} />
            <PlayFlipDrawReveal stepKey={current?.seq} draw={draw} definitions={view.definitions} reduced={reduced} />
            <PlayFlipCinema stepKey={current?.seq} kind={cinemaKind} bonus={view.options.luckySevenBonus} />
            <RoundSummarySheet
                summary={playback.summary}
                onClose={playback.dismissSummary}
                players={players}
                me={viewerId}
                definitions={view.definitions}
                reduced={reduced}
            />
        </div>
    );
}

// --- Final table ------------------------------------------------------------------------

/** The match is over: the last round's lines and the final race (Results' "See final table"). */
function FinalTable({ match, players }) {
    const view = match.view;
    const reduced = useIsMotionReduced();
    const summary = useMemo(() => {
        const fromEvents = roundSummaryFrom(match.events, collectCardKeys(view), view.options.targetScore);
        return fromEvents ?? standingsFromView(view);
    }, [match.events, view]);

    return (
        <div className="pf-table">
            <header>
                <div className="display text-[26px] leading-none">Round {summary.round}</div>
                <p className="mt-1 text-xs text-tx-2">The last round · first to {view.options.targetScore}</p>
            </header>
            <RoundBoard summary={summary} players={players} me={match.seat} definitions={view.definitions} reduced={reduced} />
        </div>
    );
}

// --- Plugin Table -----------------------------------------------------------------------

/**
 * The plugin Table contract: { match, room, players, me, sendCommand, readOnly, onPlayedThrough }.
 * The game's player ids are seats, so the table identifies the viewer by match.seat rather than
 * `me`. The live table stays up when the match ends, so its last beats play before the shell
 * shows the results; readOnly (Results' "See final table") draws the final table.
 */
export function PlayFlipTable({ match, players, sendCommand, readOnly, onPlayedThrough }) {
    if (readOnly) {
        return <FinalTable match={match} players={players} />;
    }
    return (
        <ZoneTransitionProvider>
            <LiveTable match={match} players={players} sendCommand={sendCommand} onPlayedThrough={onPlayedThrough} />
        </ZoneTransitionProvider>
    );
}
