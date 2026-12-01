// The bar above the hand, in one of three modes:
//   confirm    a move aimed at other players, named in full: "Steal Lantern Row from Mia?"
//   selected   the selected card, what to tap next, and verb chips for moves with no place
//              (flip a wild, say Nope) or for several moves ending on the same place
//   turn       whose turn it is, plays left, and the turn's buttons (Draw, Discard, End turn)
import { motion } from 'framer-motion';
import { Avatar, TurnTimerRing, useMotionPreset } from '@play/ui-kit';
import { cardName } from '../model/cards.js';
import { confirmVerb, describeMove, hintFor } from '../model/words.js';
import { useTable } from './TableContext.js';

function ConfirmBar() {
    const { ctx, input, isSending } = useTable();
    const move = input.confirming;
    return (
        <div className="pd-bar pd-bar--confirm" role="group" aria-label="Confirm your play">
            <p className="pd-bar__text">{describeMove(ctx, move)}?</p>
            <div className="pd-bar__buttons">
                <button type="button" className="btn-ghost btn-sm" onClick={input.clear}>
                    Cancel
                </button>
                <button type="button" className="btn-primary btn-sm" disabled={isSending} onClick={() => input.sendMove(move.command)}>
                    {confirmVerb(ctx, move)}
                </button>
            </div>
        </div>
    );
}

function selectedCardName(ctx, sourceKey) {
    const cardId = Number(sourceKey.split(':')[1]);
    const entry = ctx.cards.get(cardId);
    if (!entry) {
        return 'Card';
    }
    return cardName(ctx.view, entry.card);
}

function SelectedBar() {
    const { ctx, input, isSending } = useTable();
    const { step, selection } = input;
    const hint = hintFor(ctx, step.targetSpots);
    let stepLabel = null;
    if (selection.path.length > 0 && step.targetKeys.size > 0) {
        stepLabel = `Step ${selection.path.length + 1}`;
    }

    return (
        <div className="pd-bar pd-bar--selected" role="group" aria-label="Selected card">
            <div className="pd-bar__text">
                <strong>{selectedCardName(ctx, selection.sourceKey)}</strong>
                {stepLabel && <span className="pill-acc ml-2">{stepLabel}</span>}
                {hint && <span className="pd-bar__hint">{hint}</span>}
            </div>
            <div className="pd-bar__buttons">
                {step.finished.map((move, index) => (
                    <button key={index} type="button" className="btn-primary btn-sm" disabled={isSending} onClick={() => input.finish(move)}>
                        {describeMove(ctx, move)}
                    </button>
                ))}
                <button type="button" className="btn-ghost btn-sm" aria-label="Cancel selection" onClick={input.clear}>
                    ✕
                </button>
            </div>
        </div>
    );
}

function playsLeftText(playsLeft) {
    if (playsLeft === 0) {
        return 'no plays left';
    }
    if (playsLeft === 1) {
        return '1 play left';
    }
    return `${playsLeft} plays left`;
}

function turnText(ctx, turn) {
    if (!turn) {
        return 'Waiting to start';
    }
    const winnerId = ctx.view.status?.winnerId;
    if (winnerId !== undefined && winnerId !== null) {
        return `${ctx.nameOf(winnerId)} won the deal`;
    }

    const isMine = turn.playerId === ctx.viewerId;
    const who = isMine ? 'Your turn' : `${ctx.nameOf(turn.playerId)}'s turn`;
    if (turn.phase === 'draw') {
        return isMine ? 'Your turn · draw to start' : `${who} · drawing`;
    }
    if (turn.phase === 'responses') {
        return `${who} · waiting on answers`;
    }
    if (turn.phase === 'discard') {
        return isMine ? 'Too many cards · discard' : `${who} · discarding`;
    }
    return `${who} · ${playsLeftText(turn.playsLeft)}`;
}

/**
 * props (turn mode): turn (turnInfo), turnPlayer ({ name, color }), buttons: [{ label, onClick,
 * primary }]
 */
function TurnBar({ turn, turnPlayer, buttons }) {
    const { ctx, isSending } = useTable();
    const isMine = turn?.playerId === ctx.viewerId;
    return (
        <div className="pd-bar pd-bar--turn" data-mine={isMine ? '' : undefined}>
            {turnPlayer && (
                <TurnTimerRing progress={1}>
                    <Avatar name={turnPlayer.name} color={turnPlayer.color} size="sm" />
                </TurnTimerRing>
            )}
            <p className="pd-bar__text pd-bar__turn" aria-live="polite">
                {turnText(ctx, turn)}
            </p>
            <div className="pd-bar__buttons">
                {buttons.map((button) => (
                    <button
                        key={button.label}
                        type="button"
                        className={button.primary ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'}
                        disabled={isSending}
                        onClick={button.onClick}
                    >
                        {button.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

export function ActionBar({ turn, turnPlayer, buttons }) {
    const { input } = useTable();
    const { variant, transition } = useMotionPreset();

    let mode = 'turn';
    let content = <TurnBar turn={turn} turnPlayer={turnPlayer} buttons={buttons} />;
    if (input.confirming) {
        mode = 'confirm';
        content = <ConfirmBar />;
    } else if (input.hasSelection) {
        mode = 'selected';
        content = <SelectedBar />;
    }

    return (
        // A new key per mode replays the entrance when the bar changes mode.
        <motion.div key={mode} variants={variant('rise')} initial="hidden" animate="shown" transition={transition}>
            {content}
        </motion.div>
    );
}
