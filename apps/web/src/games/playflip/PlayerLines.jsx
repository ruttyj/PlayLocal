// The players' lines (E1 option A "Everyone's line"): one compact line per opponent, and your own
// line big above the buttons with your round score, the Lucky Seven meter and the bust risk.
import { useEffect, useRef, useState } from 'react';
import { animate } from 'framer-motion';
import { Avatar, TurnTimerRing, useZoneAnchor } from '@play/ui-kit';
import { ActionGlyph } from './faces.jsx';
import { LUCKY_SEVEN_COUNT, PlayerStatus, lineZoneId } from './model.js';
import { LineCards } from './LineCards.jsx';

// --- Small parts --------------------------------------------------------------------

export function StatusChip({ status }) {
    return (
        <span className="pf-chip" data-tone={status.tone}>
            {status.label}
        </span>
    );
}

/** A number that counts up (or down) to its new value; jumps under reduced motion. */
export function AnimatedScore({ value, reduced, className = '', struck = false, style }) {
    const [shown, setShown] = useState(value);
    const fromRef = useRef(value);

    useEffect(() => {
        if (reduced) {
            fromRef.current = value;
            setShown(value);
            return undefined;
        }
        const controls = animate(fromRef.current, value, {
            duration: 0.55,
            ease: 'easeOut',
            onUpdate: (latest) => {
                fromRef.current = latest;
                setShown(Math.round(latest));
            },
        });
        return () => controls.stop();
    }, [value, reduced]);

    return (
        <span className={`pf-score ${className}`} data-struck={struck ? '' : undefined} style={style}>
            {shown}
        </span>
    );
}

/** Seven dots, one per different number: the Lucky Seven meter. */
export function LuckyMeter({ count }) {
    const dots = [];
    for (let index = 0; index < LUCKY_SEVEN_COUNT; index += 1) {
        dots.push(<i key={index} data-on={index < count ? '' : undefined} />);
    }
    return (
        <span className="pf-meter" data-hot={count >= LUCKY_SEVEN_COUNT - 2 ? '' : undefined} role="img" aria-label={`${count} of ${LUCKY_SEVEN_COUNT} different numbers`}>
            {dots}
        </span>
    );
}

/** The race to the target score: the banked total, plus this round's points as a lighter tail. */
function RaceBar({ total, roundScore, targetScore }) {
    const totalShare = Math.min(1, total / targetScore);
    const withRound = Math.min(1, (total + roundScore) / targetScore);
    return (
        <span className="pf-race" aria-hidden="true">
            <i className="pf-race__round" style={{ width: `${withRound * 100}%` }} />
            <i className="pf-race__total" style={{ width: `${totalShare * 100}%` }} />
        </span>
    );
}

function TurnAvatar({ player, isTurn, size }) {
    const avatar = <Avatar name={player.name} color={player.color} size={size} offline={!player.online} />;
    if (!isTurn) {
        return avatar;
    }
    return <TurnTimerRing progress={1}>{avatar}</TurnTimerRing>;
}

function LifelineChip() {
    return (
        <span className="pf-chip" data-tone="life" title="Lifeline: cancels your next repeat">
            <ActionGlyph action="lifeline" />
            Lifeline
        </span>
    );
}

// --- The line frame -----------------------------------------------------------------

// The line's outer box: the flight anchor for line:<id>, and a button while it can be picked as
// a choice's target.
function LineFrame({ playerId, className, status, isTurn, target, moment, label, children }) {
    const anchorRef = useZoneAnchor(lineZoneId(playerId));
    const attributes = {
        ref: anchorRef,
        className: `pf-line ${className}`,
        'data-status': status,
        'data-turn': isTurn ? '' : undefined,
        'data-targetable': target?.isTargetable ? '' : undefined,
        'data-picked': target?.isPicked ? '' : undefined,
        'data-dimmed': target?.isDimmed ? '' : undefined,
        'data-moment': moment ?? undefined,
    };

    if (!target?.isTargetable) {
        return (
            <section {...attributes} aria-label={label}>
                {children}
            </section>
        );
    }
    return (
        <section
            {...attributes}
            role="button"
            tabIndex={0}
            aria-pressed={target.isPicked}
            aria-label={`${label}. Pick`}
            onClick={target.onPick}
            onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    target.onPick();
                }
            }}
        >
            {children}
        </section>
    );
}

function BustStamp({ show }) {
    if (!show) {
        return null;
    }
    return (
        <span className="pf-stamp" aria-hidden="true">
            Bust
        </span>
    );
}

// --- Opponent line ------------------------------------------------------------------

/**
 * One compact line.
 * props: player (the room's { name, color, online }), record (view.players entry to draw),
 *   status (model.lineStatus), cards, definitions, hidden, cardSize, isTurn, target?
 *   ({ isTargetable, isPicked, isDimmed, onPick }), moment ('bust' | 'lucky' | 'lock' | 'life'),
 *   sourceCardId, targetScore, reduced
 */
export function OpponentLine({ player, record, status, cards, definitions, hidden, cardSize, isTurn, target, moment, sourceCardId, targetScore, reduced }) {
    const isBusted = record.status === PlayerStatus.BUSTED;
    const label = `${player.name}: ${status.label}, ${record.roundScore} this round, ${record.total} total`;

    return (
        <LineFrame playerId={record.playerId} className="" status={record.status} isTurn={isTurn} target={target} moment={moment} label={label}>
            <div className="flex w-[64px] min-w-0 flex-col items-start gap-0.5">
                <div className="flex items-center gap-1.5">
                    <TurnAvatar player={player} isTurn={isTurn} size="sm" />
                </div>
                <b className="max-w-full truncate text-[13px] leading-tight">{player.name}</b>
                <span className="text-[11px] tabular-nums leading-none text-tx-2">{record.total} total</span>
            </div>

            <LineCards cards={cards} definitions={definitions} size={cardSize} hidden={hidden} showRepeats={isBusted} sourceCardId={sourceCardId} emptyText="No cards yet" />

            <div className="flex flex-col items-end gap-1">
                <StatusChip status={status} />
                <div className="flex items-center gap-1.5">
                    {record.hasLifeline && (
                        <span className="text-[#5fe0b0]" title="Holds a Lifeline" aria-label="Holds a Lifeline">
                            <ActionGlyph action="lifeline" />
                        </span>
                    )}
                    <AnimatedScore value={record.roundScore} reduced={reduced} struck={isBusted} className="text-[24px]" />
                </div>
            </div>

            <BustStamp show={moment === 'bust'} />
            <RaceBar total={record.total} roundScore={record.roundScore} targetScore={targetScore} />
        </LineFrame>
    );
}

// --- Your line ----------------------------------------------------------------------

// Green under 15%, amber under 30%, red from there.
function riskColorClass(percent) {
    if (percent >= 30) {
        return 'text-bad';
    }
    if (percent >= 15) {
        return 'text-warn';
    }
    return 'text-ok';
}

function myScoreColorClass(isLucky, isBusted) {
    if (isLucky) {
        return 'text-[#ffd166]';
    }
    if (isBusted) {
        return '';
    }
    return 'text-acc';
}

function BustRiskLine({ risk }) {
    if (!risk) {
        return null;
    }
    const percent = Math.round(risk.chance * 100);
    let words = `${risk.bustCards} of ${risk.poolCount} cards left would bust you`;
    if (risk.bustCards === 0) {
        words = 'No card left can bust you';
    }

    return (
        <div className="mt-2.5">
            <div className="mb-1 flex items-center justify-between text-[11.5px] text-tx-1">
                <span>{words}</span>
                <b className={`tabular-nums ${riskColorClass(percent)}`}>{percent}%</b>
            </div>
            <div className="pf-risk" role="meter" aria-label="Chance your next card busts you" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                <i style={{ width: `${Math.max(percent, 2)}%`, '--fill': Math.max(risk.chance, 0.02) }} />
            </div>
        </div>
    );
}

/**
 * Your own line, big. Same props as OpponentLine plus `risk` (model.bustRisk, or null).
 */
export function MyLine({ player, record, status, cards, definitions, hidden, isTurn, target, moment, sourceCardId, targetScore, reduced, risk }) {
    const isBusted = record.status === PlayerStatus.BUSTED;
    const isLucky = status.key === 'lucky';
    const label = `You: ${status.label}, ${record.roundScore} this round, ${record.total} total`;

    return (
        <LineFrame playerId={record.playerId} className="pf-mine-line" status={record.status} isTurn={isTurn} target={target} moment={moment} label={label}>
            <div className="col-span-3 flex items-center gap-2.5">
                <TurnAvatar player={player} isTurn={isTurn} size="md" />
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <b className="truncate text-[15px]">You</b>
                        <span className="text-xs tabular-nums text-tx-2">{record.total} total</span>
                        <StatusChip status={status} />
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                        <LuckyMeter count={Math.min(record.numberCount, LUCKY_SEVEN_COUNT)} />
                        <span className="text-[11.5px] text-tx-2">{record.numberCount} of 7 numbers</span>
                    </div>
                </div>
                <div className="text-right">
                    <div className="tiny">This round</div>
                    <AnimatedScore
                        value={record.roundScore}
                        reduced={reduced}
                        struck={isBusted}
                        className={`text-[44px] ${myScoreColorClass(isLucky, isBusted)}`}
                    />
                </div>
            </div>

            <div className="col-span-3 mt-2 min-h-[90px]">
                <LineCards cards={cards} definitions={definitions} size="md" hidden={hidden} showRepeats={isBusted} sourceCardId={sourceCardId} emptyText="Your cards land here" />
            </div>

            {(record.hasLifeline || risk) && (
                <div className="col-span-3">
                    {record.hasLifeline && (
                        <div className="mt-2 flex items-center gap-2 text-[11.5px] text-tx-1">
                            <LifelineChip />
                            <span>Your next repeat is cancelled instead of busting you.</span>
                        </div>
                    )}
                    <BustRiskLine risk={risk} />
                </div>
            )}

            <BustStamp show={moment === 'bust'} />
            <RaceBar total={record.total} roundScore={record.roundScore} targetScore={targetScore} />
        </LineFrame>
    );
}
