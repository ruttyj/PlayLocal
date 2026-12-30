// The four shared build piles, big in the middle (D1 option A). Each shows its top card with the
// 1→12 tick bar and a "next N" hint; once a card is selected, the piles it fits glow, show the
// number the play would make and take the tap (G1). For a ± or ×÷ each pile it fits is split in
// two halves, with a number and a tap of their own: − or ÷ on the left, + or × on the right. A pile that reaches 12 bursts
// before its cards fly back to the deck (F1 cinematic).
import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { TOP_NUMBER } from '@play/game-playskip/special-cards';
import { Card, dropTargetProps, useMotionPreset, useZoneAnchor } from '@play/ui-kit';
import { buildPileFace, faceOf, numberFace } from './faces.js';
import { buildHint, countCards, landedCards, landedValue, previewPlay } from './tableModel.js';
import { targetsIn } from './targeting.js';

const BUILD_CARD_STYLE = { '--w': 'var(--pc-build-w)' };

function ClearBurst() {
    const { reduced } = useMotionPreset('cinematic');
    const fullFace = { ...numberFace(TOP_NUMBER), progress: { at: TOP_NUMBER, of: TOP_NUMBER } };

    if (reduced) {
        return (
            <motion.div className="pc-burst" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: 1.2 }}>
                <span className="pc-burst__label">Cleared</span>
            </motion.div>
        );
    }
    return (
        <div className="pc-burst" aria-hidden="true">
            <motion.span
                className="pc-burst__ring"
                initial={{ opacity: 0.95, scale: 0.92 }}
                animate={{ opacity: 0, scale: 1.7 }}
                transition={{ duration: 0.9, ease: 'easeOut' }}
            />
            <motion.div
                initial={{ scale: 0.92, opacity: 1, rotate: 0 }}
                animate={{ scale: [0.92, 1.2, 1.04], opacity: [1, 1, 0], rotate: [0, -4, 6] }}
                transition={{ duration: 1.1, times: [0, 0.35, 1], ease: 'easeOut' }}
            >
                <Card face={fullFace} size="lg" style={BUILD_CARD_STYLE} />
            </motion.div>
            <motion.span
                className="pc-burst__label"
                initial={{ y: 8, opacity: 0, scale: 0.8 }}
                animate={{ y: [8, 0, 0, -8], opacity: [0, 1, 1, 0], scale: [0.8, 1.1, 1, 1] }}
                transition={{ duration: 1.25, times: [0, 0.2, 0.8, 1] }}
            >
                12 · Cleared
            </motion.span>
        </div>
    );
}

/**
 * The pile's face-up content: the card under the top for depth, the top card, or the empty slot. Not
 * read out, because the label of whatever it is drawn in says it.
 */
function PileContent({ cards, value, definitions }) {
    const top = cards.at(-1);
    if (!top) {
        return <span className="pc-build__empty" aria-hidden="true">0</span>;
    }
    return (
        <>
            {cards.length > 1 && <span className="pc-build__under" style={{ transform: 'translate(2px, 3px)' }} aria-hidden="true" />}
            <Card face={buildPileFace(top, definitions, value)} size="lg" style={BUILD_CARD_STYLE} aria-hidden="true" />
        </>
    );
}

/**
 * A place to put the selected card: the whole pile, over its card (children), or one half of it. Shows
 * the number the pile would be at after the play. The label says it too.
 */
function PlayTarget({ pile, target, isHalf, selectedCard, definitions, onTapTarget, children }) {
    const { place, move } = target;
    const { value, isComplete, label, text } = previewPlay(pile, selectedCard, definitions, move.command.operation);
    return (
        <button
            type="button"
            className={isHalf ? 'pc-build__half' : 'pc-build__slot'}
            data-targetable=""
            {...dropTargetProps(place)}
            aria-label={`Play on build pile ${pile.pileNumber} (${text})`}
            onClick={() => onTapTarget(place)}
        >
            {children}
            <span className="pc-build__preview" aria-hidden="true">
                {isHalf && <b>{label}</b>}
                {value}
                {isComplete && <small>clears</small>}
            </span>
        </button>
    );
}

/**
 * props:
 *   pile          tableModel.readBuildPiles entry
 *   targets       the places on the pile the selected card can go (targeting.targetsIn)
 *   selectedCard  the card about to be played; never null when there are targets
 *   burstKey      set while the pile's clear burst shows
 */
function BuildPile({ pile, definitions, inFlight, targets, selectedCard, burstKey, onTapTarget }) {
    const anchorRef = useZoneAnchor(pile.zoneId);
    // A card still flying here isn't drawn yet, so the pile shows the number under it meanwhile.
    const cards = landedCards(pile.cards, inFlight);
    const value = landedValue(pile, cards, definitions);
    const hint = buildHint(value);
    const label = `Build pile ${pile.pileNumber}: ${value === 0 ? 'empty' : `at ${value}`}`;
    const content = <PileContent cards={cards} value={value} definitions={definitions} />;
    const playProps = { pile, selectedCard, definitions, onTapTarget };

    let slot;
    if (targets.length > 1) {
        slot = (
            <div className="pc-build__slot" data-split="" role="group" aria-label={label}>
                {content}
                <div className="pc-build__halves">
                    {targets.map((target) => (
                        <PlayTarget key={target.place} target={target} isHalf {...playProps} />
                    ))}
                </div>
            </div>
        );
    } else if (targets.length === 1) {
        slot = (
            <PlayTarget target={targets[0]} {...playProps}>
                {content}
            </PlayTarget>
        );
    } else {
        slot = (
            <div className="pc-build__slot" role="img" aria-label={label}>
                {content}
            </div>
        );
    }

    return (
        <div className="pc-build" ref={anchorRef} data-zone-id={pile.zoneId}>
            {/* The burst sits beside the slot: the slot is a new element each time it becomes a
                target, which would play the burst again. */}
            <div className="pc-build__frame">
                {slot}
                {burstKey && <ClearBurst key={burstKey} />}
            </div>
            <span className="pc-build__hint">{hint}</span>
        </div>
    );
}

/** Over the Action pile while its player picks cards to swap: what to do, then what pressing the pile does. */
function SwapLabel({ count }) {
    return (
        <span className="pc-swap">
            {count === 0 ? 'Pick cards' : <span>Confirm <b>{countCards(count)}</b> to swap</span>}
        </span>
    );
}

/**
 * The action pile has no number to build toward. A Swap lies on it until its player has chosen.
 * swapConfirm: for that player { count (cards picked), isSending, onConfirm }, else null. The pile is then the button
 * that sends the choice. It takes no taps before a card is picked: the player has only just tapped it.
 */
function ActionPile({ pile, inFlight, move, onTapTarget, swapConfirm }) {
    const anchorRef = useZoneAnchor('action');
    const slotRef = useRef(null);
    const isChoosing = swapConfirm !== null;
    useEffect(() => {
        if (isChoosing) {
            slotRef.current.scrollIntoView({ block: 'nearest' });
        }
    }, [isChoosing]);

    const top = inFlight.has(pile.top?.id) ? null : pile.top;
    const face = faceOf(top);
    const Slot = move || isChoosing ? 'button' : 'div';
    let slotProps = {
        role: 'img',
        'aria-label': `Action pile, ${face?.ariaLabel ?? 'empty'}`,
    };
    if (isChoosing) {
        const canConfirm = swapConfirm.count > 0 && !swapConfirm.isSending;
        slotProps = {
            type: 'button',
            'data-swap': '',
            // Not disabled, which would take the keyboard focus away.
            'aria-disabled': !canConfirm,
            onClick: canConfirm ? swapConfirm.onConfirm : undefined,
        };
    } else if (move) {
        slotProps = {
            type: 'button',
            'data-targetable': '',
            'aria-label': `Play ${move.label} on Action pile`,
            ...dropTargetProps('action'),
            onClick: () => onTapTarget('action'),
        };
    }

    return (
        <div className="pc-action" data-zone-id="action" ref={anchorRef}>
            <Slot ref={slotRef} className="pc-build__slot" {...slotProps}>
                {face ? (
                    <Card face={face} size="lg" style={BUILD_CARD_STYLE} aria-hidden="true" />
                ) : (
                    <span className="pc-build__empty" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M14 2 4 14h7l-1 8 10-12h-7z" />
                        </svg>
                    </span>
                )}
                {isChoosing && <SwapLabel count={swapConfirm.count} />}
            </Slot>
            <span className="pc-build__hint">Action</span>
        </div>
    );
}

export function BuildRow({ piles, actionPile, definitions, inFlight, targets, selectedCard, bursts, onTapTarget, swapConfirm }) {
    return (
        <section className="pc-builds" aria-label={actionPile ? 'Build and action piles' : 'Build piles'}>
            {piles.map((pile) => (
                <BuildPile
                    key={pile.zoneId}
                    pile={pile}
                    definitions={definitions}
                    inFlight={inFlight}
                    targets={targetsIn(targets, pile.zoneId)}
                    selectedCard={selectedCard}
                    burstKey={bursts.get(pile.pileNumber)}
                    onTapTarget={onTapTarget}
                />
            ))}
            {actionPile && (
                <ActionPile
                    pile={actionPile}
                    inFlight={inFlight}
                    move={targets.get('action')}
                    onTapTarget={onTapTarget}
                    swapConfirm={swapConfirm}
                />
            )}
        </section>
    );
}
