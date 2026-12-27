// The four shared build piles, big in the middle (D1 option A). Each shows its top card with the
// 1→12 tick bar and a "next N" hint; once a card is selected, the piles it fits glow, show the
// number the play would make and take the tap (G1). A pile that reaches 12 bursts before its cards
// fly back to the deck (F1 cinematic).
import { motion } from 'framer-motion';
import { TOP_NUMBER } from '@play/game-playskip/special-cards';
import { Card, dropTargetProps, useMotionPreset, useZoneAnchor } from '@play/ui-kit';
import { buildPileFace, numberFace } from './faces.js';
import { buildHint, landedCards, landedValue, previewPlay } from './tableModel.js';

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

/** The pile's face-up content: the card under the top for depth, the top card, or the empty slot. */
function PileContent({ cards, value, definitions }) {
    const top = cards.at(-1);
    if (!top) {
        return <span className="pc-build__empty">0</span>;
    }
    return (
        <>
            {cards.length > 1 && <span className="pc-build__under" style={{ transform: 'translate(2px, 3px)' }} aria-hidden="true" />}
            <Card face={buildPileFace(top, definitions, value)} size="lg" style={BUILD_CARD_STYLE} />
        </>
    );
}

/** The number the pile would be at after the play, over its card. The button's label says it too. */
function PlayPreview({ value, isComplete }) {
    return (
        <span className="pc-build__preview" aria-hidden="true">
            {value}
            {isComplete && <small>clears</small>}
        </span>
    );
}

/**
 * props:
 *   pile          tableModel.readBuildPiles entry
 *   target        the move that puts the selected card here, or undefined
 *   selectedCard  the card about to be played; never null when there is a target
 *   burstKey      set while the pile's clear burst shows
 */
function BuildPile({ pile, definitions, inFlight, target, selectedCard, burstKey, onTapTarget }) {
    const anchorRef = useZoneAnchor(pile.zoneId);
    // A card still flying here isn't drawn yet, so the pile shows the number under it meanwhile.
    const cards = landedCards(pile.cards, inFlight);
    const value = landedValue(pile, cards, definitions);
    const hint = buildHint(value);
    const content = <PileContent cards={cards} value={value} definitions={definitions} />;

    let slot;
    if (target) {
        const preview = previewPlay(pile, selectedCard, definitions);
        slot = (
            <button
                type="button"
                className="pc-build__slot"
                data-targetable=""
                {...dropTargetProps(pile.zoneId)}
                aria-label={`Play on build pile ${pile.pileNumber} (${preview.text})`}
                onClick={() => onTapTarget(pile.zoneId)}
            >
                {content}
                <PlayPreview value={preview.value} isComplete={preview.isComplete} />
            </button>
        );
    } else {
        slot = (
            <div className="pc-build__slot" role="img" aria-label={`Build pile ${pile.pileNumber}: ${value === 0 ? 'empty' : `at ${value}`}`}>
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

/** props: piles, definitions, inFlight, targets (Map zoneId -> move), selectedCard, bursts, onTapTarget */
export function BuildRow({ piles, definitions, inFlight, targets, selectedCard, bursts, onTapTarget }) {
    return (
        <section className="pc-builds" aria-label="Build piles">
            {piles.map((pile) => (
                <BuildPile
                    key={pile.zoneId}
                    pile={pile}
                    definitions={definitions}
                    inFlight={inFlight}
                    target={targets.get(pile.zoneId)}
                    selectedCard={selectedCard}
                    burstKey={bursts.get(pile.pileNumber)}
                    onTapTarget={onTapTarget}
                />
            ))}
        </section>
    );
}
