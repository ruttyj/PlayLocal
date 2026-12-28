// The sheets (C2: "table for one pick, sheet for more"): the picks sheet for a move's cards
// (discarding, Rent Hikes to add), the request sheet for answering a request (pay, Nope, give
// in), the card inspector and the table log. Every choice a sheet offers comes from a move;
// picks are checked as the server will check them before Send is enabled.
import { useEffect, useState } from 'react';
import { Sheet } from '@play/ui-kit';
import { cardName, cardDescription, cardValue } from '../model/cards.js';
import { checkPick, commandWithPicks, suggestedPicks, togglePick } from '../model/picks.js';
import { describeMove, nopeChainChips, requestHeading } from '../model/words.js';
import { PdCard } from './PdCard.jsx';
import { useTable } from './TableContext.js';

// --- Picking cards ------------------------------------------------------------------

function valueFinder(ctx) {
    return (cardId) => {
        const entry = ctx.cards.get(cardId);
        if (!entry) {
            return 0;
        }
        return cardValue(ctx.view, entry.card);
    };
}

/** A row of cards to tap in and out of the choice. groups: [{ label, cardIds }] */
function CardChoice({ groups, picked, onToggle }) {
    const { ctx } = useTable();
    return (
        <div className="flex flex-col gap-3">
            {groups.map((group) => (
                <div key={group.label}>
                    <div className="tiny mb-1.5">{group.label}</div>
                    <div className="pd-choice">
                        {group.cardIds.map((cardId) => {
                            const entry = ctx.cards.get(cardId);
                            return (
                                <PdCard
                                    key={cardId}
                                    view={ctx.view}
                                    card={entry?.card ?? null}
                                    size="md"
                                    selected={picked.includes(cardId)}
                                    onTap={() => onToggle(cardId)}
                                />
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );
}

/** The pick's choice, starting from the move's suggestion, reset when the move changes. */
function usePicked(move, pick) {
    const moveKey = JSON.stringify(move?.command ?? null);
    const [picked, setPicked] = useState(() => (move && pick ? suggestedPicks(move, pick) : []));

    useEffect(() => {
        if (move && pick) {
            setPicked(suggestedPicks(move, pick));
        }
        // Only a different move resets the choice; a re-render with the same one keeps it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [moveKey]);

    function toggle(cardId) {
        setPicked((current) => togglePick(current, cardId, pick.max));
    }
    return [picked, toggle, setPicked];
}

/**
 * A move's first pick in a sheet: discarding (groups: the hand), Rent Hikes (optional extras).
 * props: open, onOpenChange, move, title, description, sendLabel(picked), dismissible
 */
export function PicksSheet({ open, onOpenChange, move, title, description, sendLabel, dismissible = true }) {
    const { ctx, input, isSending } = useTable();
    const pick = move?.picks?.[0];
    const [picked, toggle] = usePicked(move, pick);
    if (!move || !pick) {
        return null;
    }

    const check = checkPick(pick, picked, valueFinder(ctx));
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title={title}
            description={description}
            dismissible={dismissible}
            footer={
                <div className="flex flex-col gap-2">
                    {!check.ok && <p className="text-center text-xs text-warn">{check.problem}</p>}
                    <button
                        type="button"
                        className="btn-primary w-full"
                        disabled={!check.ok || isSending}
                        onClick={() => input.sendMove(commandWithPicks(move, pick, picked))}
                    >
                        {sendLabel(picked)}
                    </button>
                </div>
            }
        >
            <CardChoice groups={[{ label: `Pick ${pick.min === pick.max ? pick.max : `${pick.min}–${pick.max}`}`, cardIds: pick.options }]} picked={picked} onToggle={toggle} />
        </Sheet>
    );
}

// --- Answering a request ------------------------------------------------------------

function NopeChain({ request }) {
    const { ctx } = useTable();
    const chips = nopeChainChips(ctx, request);
    if (chips.length < 2) {
        return null;
    }
    return (
        <div className="pd-chain" aria-label="Nope chain">
            {chips.map((chip, index) => (
                <span key={index} className={index === 0 ? 'pill' : 'pill pd-chain__nope'}>
                    {index > 0 && <span aria-hidden="true">→ </span>}
                    {chip}
                </span>
            ))}
        </div>
    );
}

// Payment cards grouped as the C2 mockup draws them: bank first, then districts.
function paymentGroups(ctx, pick) {
    const bank = [];
    const districts = [];
    for (const cardId of pick.options) {
        const zoneId = ctx.cards.get(cardId)?.zoneId ?? '';
        if (zoneId.startsWith('bank:')) {
            bank.push(cardId);
        } else {
            districts.push(cardId);
        }
    }

    const groups = [];
    if (bank.length > 0) {
        groups.push({ label: 'Bank', cardIds: bank });
    }
    if (districts.length > 0) {
        groups.push({ label: 'Properties', cardIds: districts });
    }
    return groups;
}

function PaymentChoice({ move, picked, toggle, setPicked }) {
    const { ctx } = useTable();
    const pick = move.picks[0];
    const check = checkPick(pick, picked, valueFinder(ctx));
    const owed = pick.minValue;
    const percent = Math.min(100, Math.round((check.total / Math.max(owed, 1)) * 100));

    if (pick.options.length === 0) {
        return <p className="pd-muted">You have nothing to pay with, so you pay nothing.</p>;
    }
    return (
        <div className="flex flex-col gap-3">
            <div className="pd-meter" aria-label={`${check.total} of ${owed}`}>
                <span className="pd-meter__fill" style={{ width: `${percent}%` }} data-full={check.total >= owed ? '' : undefined} />
                <span className="pd-meter__text">
                    {check.total} / {owed}
                </span>
                <button type="button" className="pill" onClick={() => setPicked([])}>
                    Clear
                </button>
                <button type="button" className="pill" onClick={() => setPicked(suggestedPicks(move, pick))}>
                    Suggest
                </button>
            </div>
            <CardChoice groups={paymentGroups(ctx, pick)} picked={picked} onToggle={toggle} />
        </div>
    );
}

function nopeLabel(count) {
    if (count === 1) {
        return 'Nope it · you have 1';
    }
    return `Nope it · you have ${count}`;
}

function acceptLabel(request) {
    if (request.respondentId === request.authorId) {
        return 'Accept the Nope';
    }
    return 'Let it happen';
}

function RequestFooter({ request, answers, payCheck, onPay }) {
    const { input, isSending } = useTable();
    return (
        <div className="flex flex-col gap-2">
            {answers.pay && !payCheck.ok && <p className="text-center text-xs text-warn">{payCheck.problem}</p>}
            <div className="flex gap-2">
                {answers.sayNo.length > 0 && (
                    <button type="button" className="btn-primary pd-btn-nope flex-1" disabled={isSending} onClick={() => input.sendMove(answers.sayNo[0].command)}>
                        {nopeLabel(answers.sayNo.length)}
                    </button>
                )}
                {answers.pay && (
                    <button type="button" className="btn-primary flex-1" disabled={!payCheck.ok || isSending} onClick={onPay}>
                        {payCheck.total === 0 ? 'Pay nothing' : `Pay ${payCheck.total}`}
                    </button>
                )}
                {answers.giveIn && (
                    <button type="button" className="btn-ghost flex-1" disabled={isSending} onClick={() => input.sendMove(answers.giveIn.command)}>
                        {acceptLabel(request)}
                    </button>
                )}
            </div>
        </div>
    );
}

/**
 * The request waiting on the viewer (C2 frames 2–4). props: open, onOpenChange, request,
 * answers ({ pay, giveIn, sayNo }, from answersFor).
 */
export function RequestSheet({ open, onOpenChange, request, answers }) {
    const { ctx, input } = useTable();
    const payPick = answers?.pay?.picks?.[0];
    const [picked, toggle, setPicked] = usePicked(answers?.pay, payPick);
    if (!request) {
        return null;
    }

    const heading = requestHeading(ctx, request);
    let payCheck = { ok: true, problem: null, total: 0 };
    if (payPick) {
        payCheck = checkPick(payPick, picked, valueFinder(ctx));
    }

    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title={heading.title}
            description={heading.detail}
            footer={
                <RequestFooter
                    request={request}
                    answers={answers}
                    payCheck={payCheck}
                    onPay={() => input.sendMove(commandWithPicks(answers.pay, payPick, picked))}
                />
            }
        >
            <div className="flex flex-col gap-3">
                <NopeChain request={request} />
                {answers.pay && <PaymentChoice move={answers.pay} picked={picked} toggle={toggle} setPicked={setPicked} />}
                {!answers.pay && answers.sayNo.length === 0 && <p className="pd-muted">You have no Nope to play.</p>}
            </div>
        </Sheet>
    );
}

// --- Looking ---------------------------------------------------------------------------

/** A card shown big with what it does. props: card (or null when closed), onClose */
export function CardInspector({ card, onClose }) {
    const { ctx } = useTable();
    return (
        <Sheet open={Boolean(card)} onOpenChange={(open) => !open && onClose()} title={card ? cardName(ctx.view, card) : 'Card'}>
            {card && (
                <div className="flex flex-col items-center gap-4 pb-2">
                    <PdCard view={ctx.view} card={card} size="xl" />
                    <p className="text-center text-sm text-tx-1">{cardDescription(ctx.view, card)}</p>
                </div>
            )}
        </Sheet>
    );
}

/** The table log, newest first. props: open, onOpenChange, lines */
export function LogSheet({ open, onOpenChange, lines }) {
    const newestFirst = [...lines].reverse();
    return (
        <Sheet open={open} onOpenChange={onOpenChange} title="Table log">
            <ol className="pd-log">
                {newestFirst.map((line, index) => (
                    <li key={newestFirst.length - index}>{line}</li>
                ))}
                {lines.length === 0 && <li className="pd-muted">Nothing has happened yet.</li>}
            </ol>
        </Sheet>
    );
}

/** The confirm text for a rent move with the Rent Hikes picked so far. */
export function rentSendLabel(ctx, move, picked) {
    return describeMove(ctx, { ...move, command: { ...move.command, augmentCardIds: picked } });
}
