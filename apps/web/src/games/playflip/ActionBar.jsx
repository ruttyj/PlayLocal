// The bar under your thumb: Stay and Hit on your turn (Hit on the right, E1), the target prompt
// and confirm button while you choose who a Lock In, Triple Draw or Lifeline goes to (G1 "select,
// then tap where it goes", confirm bar on moves with a target), and who the table waits on
// otherwise. Every button sends a move from legalMoves; nothing is made up here.
import { Card } from '@play/ui-kit';
import { ActionGlyph, faceForKey } from './faces.jsx';
import { PlayerStatus, choiceEffect, choiceName } from './model.js';

const CHOICE_ACTIONS = { lockIn: 'lockIn', tripleDraw: 'tripleDraw', giveLifeline: 'lifeline' };

/** 'Lock In Mia', 'Triple Draw on you', 'Give Lifeline to Jo' */
export function confirmLabel(kind, targetName) {
    if (kind === 'tripleDraw') {
        return `Triple Draw on ${targetName}`;
    }
    if (kind === 'giveLifeline') {
        return `Give Lifeline to ${targetName}`;
    }
    return `Lock In ${targetName}`;
}

function HitStay({ hit, stay, roundScore, isSending, onSend }) {
    return (
        <div className="flex gap-2.5">
            <button type="button" className="pf-stay flex-1" disabled={!stay || isSending} onClick={() => onSend(stay)} aria-keyshortcuts="S">
                Stay
                <span className="block text-[13px] font-semibold text-tx-1">bank {roundScore}</span>
            </button>
            <button type="button" className="pf-hit flex-[1.35]" disabled={!hit || isSending} onClick={() => onSend(hit)} aria-keyshortcuts="H">
                Hit
            </button>
        </div>
    );
}

function TargetChips({ targets, picked, nameOf, onPick }) {
    return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Players you can pick">
            {targets.map((target) => (
                <button
                    key={target.playerId}
                    type="button"
                    className={target.playerId === picked ? 'pill-acc' : 'pill'}
                    aria-pressed={target.playerId === picked}
                    onClick={() => onPick(target.playerId)}
                >
                    {nameOf(target.playerId)}
                </button>
            ))}
        </div>
    );
}

function ChoicePrompt({ choice, kind, cardKey, definitions, picked, nameOf, isSending, onPick, onSend }) {
    const pickedTarget = choice.targets.find((target) => target.playerId === picked) ?? null;
    const name = choiceName(kind);

    return (
        <div className="glass flex flex-col gap-2.5 p-3" role="region" aria-label={`${name}: pick a player`}>
            <div className="flex items-center gap-3">
                {cardKey && <Card face={faceForKey(cardKey, definitions)} size="sm" />}
                <div className="min-w-0 flex-1">
                    <div className="display text-[22px] leading-none text-acc">{name}</div>
                    <p className="mt-1 text-[13px] text-tx-1">Tap a glowing line: that player {choiceEffect(kind)}.</p>
                </div>
            </div>
            <TargetChips targets={choice.targets} picked={picked} nameOf={nameOf} onPick={onPick} />
            <button type="button" className="pf-hit w-full text-[24px]" disabled={!pickedTarget || isSending} onClick={() => onSend(pickedTarget.move)}>
                {pickedTarget ? confirmLabel(kind, nameOf(picked, { lower: true })) : `Pick a player`}
            </button>
        </div>
    );
}

// What the table is waiting for when this seat has nothing to do.
function waitingText({ view, me, myRecord, nameOf }) {
    if (view.choice && view.choice.chooserId !== me) {
        return `${nameOf(view.choice.chooserId)} is choosing who gets the ${choiceName(view.choice.kind)}`;
    }
    const turnPlayerId = view.round?.turnPlayerId;
    let lead = '';
    if (myRecord?.status === PlayerStatus.BUSTED) {
        lead = 'Bust: you score 0 this round. ';
    } else if (myRecord?.status === PlayerStatus.STAYED || myRecord?.status === PlayerStatus.LOCKED_IN) {
        lead = `${myRecord.roundScore} banked. `;
    }
    if (turnPlayerId === undefined || turnPlayerId === null || turnPlayerId === me) {
        return lead.trim() || 'Waiting…';
    }
    return `${lead}${nameOf(turnPlayerId)}'s turn`;
}

function Waiting({ view, me, myRecord, nameOf }) {
    const choiceAction = view.choice ? CHOICE_ACTIONS[view.choice.kind] : null;
    return (
        <div className="flex h-[58px] items-center justify-center gap-2 rounded-[18px] border border-hair bg-ink-2/80 px-4 text-center text-[15px] font-semibold text-tx-1" role="status">
            {choiceAction && (
                <span className="text-acc">
                    <ActionGlyph action={choiceAction} />
                </span>
            )}
            {waitingText({ view, me, myRecord, nameOf })}
        </div>
    );
}

/**
 * props: controls (model.controlsFrom), view, me, myRecord (your shown view.players entry),
 *   nameOf(playerId, { lower }), picked (player id or null), onPick(playerId), onSend(move),
 *   isSending, cardKeys
 */
export function ActionBar({ controls, view, me, myRecord, nameOf, picked, onPick, onSend, isSending, cardKeys }) {
    let body;
    if (controls.choice) {
        const kind = view.choice?.kind ?? 'lockIn';
        body = (
            <ChoicePrompt
                choice={controls.choice}
                kind={kind}
                cardKey={cardKeys.get(controls.choice.cardId)}
                definitions={view.definitions}
                picked={picked}
                nameOf={nameOf}
                isSending={isSending}
                onPick={onPick}
                onSend={onSend}
            />
        );
    } else if (controls.hit || controls.stay) {
        body = <HitStay hit={controls.hit} stay={controls.stay} roundScore={myRecord?.roundScore ?? 0} isSending={isSending} onSend={onSend} />;
    } else {
        body = <Waiting view={view} me={me} myRecord={myRecord} nameOf={nameOf} />;
    }
    return <div className="pf-actions">{body}</div>;
}
