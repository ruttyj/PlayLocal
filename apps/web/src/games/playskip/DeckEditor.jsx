// A deck being made or changed, in a sheet of its own: its name, how many of each card, and the
// special cards the player makes up (an operation and an amount, such as ×3). It all happens on a
// draft in here, so it answers at once, and nothing else changes until the draft is saved.
import { useEffect, useRef, useState } from 'react';
import { ERROR_CODE, LIMITS } from '@play/protocol';
import { MAX_AMOUNT, MAX_DECK_SIZE, OPERATIONS, specialCardsIn, specialKey, specialLabel } from '@play/game-playskip/special-cards';
import { Card, Sheet, useIsMotionReduced } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { ConfirmSheet } from '@/components/ConfirmSheet.jsx';
import { CloseIcon } from '@/components/icons.jsx';
import { DeckChart, DeckFan } from './DeckPicture.jsx';
import { balancedStepCards, deckSize, hasOnlyStepCards, missingNumbersWarning, specialCardWarnings } from './deckBalance.js';
import { NUMBER_KEYS, dealtCards, deckOptions, isSameDeck, tidyName } from './decks.js';
import { faceOf, specialFace } from './faces.js';
import { drawnLabel, drawnSymbol, spokenLabel } from './SpecialLabel.jsx';

// --- Numbers ------------------------------------------------------------------------

/**
 * A number between − and + that can also be typed. Typing changes it at once, never past `max`;
 * a field left empty goes back to the number it had. children (a card) stand above the number.
 */
function NumberStepper({ label, value, min, max, onChange, children }) {
    const [isEmpty, setIsEmpty] = useState(false);

    function type(event) {
        const digits = event.target.value.replace(/\D/g, '');
        const number = Number(digits);
        if (digits === '' || number < min) {
            setIsEmpty(true);
            return;
        }
        setIsEmpty(false);
        onChange(Math.min(number, max));
    }

    return (
        <div className="dk-stepper">
            <button type="button" aria-label={`Less ${label}`} aria-disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
                −
            </button>
            {children}
            <input
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                maxLength={String(MAX_DECK_SIZE).length}
                aria-label={label}
                value={isEmpty ? '' : value}
                onFocus={(event) => event.target.select()}
                onChange={type}
                onBlur={() => setIsEmpty(false)}
            />
            <button type="button" aria-label={`More ${label}`} aria-disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
                +
            </button>
            <span className="sr-only" aria-live="polite">
                {value}
            </span>
        </div>
    );
}

/** A card and its copies. `roomLeft` is how many more cards the deck can take. */
function CardCount({ cardKey, count, roomLeft, onChange, onRemove }) {
    const face = faceOf({ key: cardKey });
    const label = `${face.ariaLabel} cards`;
    return (
        <li className="dk-count" data-card={cardKey}>
            <NumberStepper label={label} value={count} min={0} max={count + roomLeft} onChange={(next) => onChange(cardKey, next)}>
                <Card face={face} size="md" disabled={count === 0} aria-hidden="true" />
            </NumberStepper>
            {onRemove && (
                <button type="button" className="dk-count__remove" aria-label={`Remove ${label}`} onClick={() => onRemove(cardKey)}>
                    Remove
                </button>
            )}
        </li>
    );
}

// --- Special cards --------------------------------------------------------------------

/** Makes up a card from an operation and an amount, showing it as it will look. */
function CardMaker({ counts, isFull, onAdd }) {
    const [operation, setOperation] = useState('PLUS');
    const [amount, setAmount] = useState(3);
    const card = { operation, amount };
    const label = specialLabel(card);
    const copies = counts[specialKey(card)] ?? 0;

    function submit(event) {
        event.preventDefault();
        if (!isFull) {
            onAdd(specialKey(card));
        }
    }

    return (
        <form className="dk-maker" onSubmit={submit}>
            <Card face={specialFace(card)} size="lg" aria-hidden="true" />
            <div className="dk-maker__choices">
                <div className="dk-maker__operations" role="group" aria-label="Operation">
                    {Object.keys(OPERATIONS).map((name) => (
                        <button key={name} type="button" aria-label={name.toLowerCase().replaceAll('_', ' ')} aria-pressed={name === operation} onClick={() => setOperation(name)}>
                            {drawnSymbol(name)}
                        </button>
                    ))}
                </div>
                <NumberStepper label="Amount" value={amount} min={1} max={MAX_AMOUNT} onChange={setAmount} />
            </div>
            <button type="submit" className="btn-ghost btn-sm dk-maker__add" aria-label={`Add ${spokenLabel(card)}`} aria-disabled={isFull}>
                <span>Add {drawnLabel(card)}</span>
            </button>
            <p className="dk-maker__copies" aria-live="polite">
                {copies === 0 ? `No ${label} in the deck yet` : `${copies} of ${label} in the deck`}
            </p>
        </form>
    );
}

// --- Always in view ---------------------------------------------------------------------

function DeckTotal({ size }) {
    return (
        <div className="dk-total">
            <p>
                <b>{size}</b> of {MAX_DECK_SIZE} cards{size === MAX_DECK_SIZE && ' · full'}
            </p>
            <div className="dk-total__track">
                <i style={{ width: `${(size / MAX_DECK_SIZE) * 100}%` }} />
            </div>
        </div>
    );
}

/** What is off balance, and one tap that puts +2 and −1 right when they are the only special cards. */
function DeckAdvice({ options, onChangeCounts }) {
    const { deck } = options;
    const specialAdvice = specialCardWarnings(options);
    const missingNumbers = missingNumbersWarning(deck);
    const advice = missingNumbers ? [missingNumbers, ...specialAdvice] : specialAdvice;

    const balanced = balancedStepCards(deck);
    const isBalancedDeckTooBig = deckSize({ stepCards: true, deck: { ...deck, ...balanced } }) > MAX_DECK_SIZE;
    const canBalance = specialAdvice.length > 0 && hasOnlyStepCards(deck) && !isBalancedDeckTooBig;

    // Advice makes the footer taller: the count that brought it on stays in view.
    useEffect(() => {
        document.activeElement.scrollIntoView({ block: 'nearest' });
    }, [advice.length]);

    return (
        <div role="status" className="dk-advice">
            {advice.map((sentence) => (
                <p key={sentence}>{sentence}</p>
            ))}
            {canBalance && (
                <button type="button" className="btn-ghost btn-sm h-11" onClick={() => onChangeCounts(balanced)}>
                    Balance +2 and −1
                </button>
            )}
        </div>
    );
}

// --- Editor --------------------------------------------------------------------------------

/**
 * props: open, deck ({ id, name, options }, id null for a new one), isInUse (the room plays it, so
 * saving it changes the room too), onSave({ name, options }, { andUse }) -> Promise that rejects
 * with the reason, onClose. A new deck needs a new key: the draft starts from the first `deck`.
 */
export function DeckEditor({ open, deck, isInUse, onSave, onClose }) {
    const [name, setName] = useState(deck.name);
    // { KEY: count }. A special card taken down to 0 stays listed here until it is saved.
    const [counts, setCounts] = useState(() => dealtCards(deck.options));
    const [problem, setProblem] = useState(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isLeaving, setIsLeaving] = useState(false);
    const nameRef = useRef(null);
    const specialRef = useRef(null);
    const isMotionReduced = useIsMotionReduced();

    const options = deckOptions(counts);
    const size = deckSize(options);
    const roomLeft = MAX_DECK_SIZE - size;
    const isChanged = tidyName(name) !== deck.name || !isSameDeck(options, deck.options);

    // A problem is about the draft as it was, so a change takes it away.
    function changeName(event) {
        setName(event.target.value);
        setProblem(null);
    }

    function changeCounts(changes) {
        setCounts((current) => ({ ...current, ...changes }));
        setProblem(null);
    }

    function changeCount(key, count) {
        changeCounts({ [key]: count });
    }

    function removeCard(key) {
        // The button goes with its card, so the focus moves to the section it was in.
        specialRef.current.focus({ preventScroll: true });
        const nextCounts = { ...counts };
        delete nextCounts[key];
        setCounts(nextCounts);
        setProblem(null);
    }

    async function save(andUse) {
        if (isSaving) {
            return;
        }
        if (tidyName(name) === '') {
            setProblem('Give the deck a name first.');
            nameRef.current.focus();
            return;
        }

        setProblem(null);
        setIsSaving(true);
        try {
            await onSave({ name: tidyName(name), options }, { andUse });
        } catch (error) {
            setProblem(errorMessage(error));
            if (error.code === ERROR_CODE.PRESET_NAME_TAKEN) {
                nameRef.current.focus();
            }
        }
        setIsSaving(false);
    }

    function requestClose() {
        if (isChanged) {
            setIsLeaving(true);
        } else {
            onClose();
        }
    }

    const footer = (
        <div className="dk-editor__footer">
            <div className="dk-editor__state">
                <DeckTotal size={size} />
                <DeckAdvice options={options} onChangeCounts={changeCounts} />
                {problem && (
                    <p role="alert" className="text-sm text-bad">
                        {problem}
                    </p>
                )}
            </div>
            <div className="dk-editor__buttons">
                {isInUse ? (
                    <button type="button" className="btn-primary" onClick={() => save(true)}>
                        {isSaving ? 'Saving…' : 'Save'}
                    </button>
                ) : (
                    <>
                        <button type="button" className="btn-ghost" onClick={() => save(false)}>
                            {isSaving ? 'Saving…' : 'Save'}
                        </button>
                        <button type="button" className="btn-primary" onClick={() => save(true)}>
                            Save and use
                        </button>
                    </>
                )}
            </div>
        </div>
    );

    return (
        <Sheet
            open={open}
            onOpenChange={(isOpen) => !isOpen && requestClose()}
            title={deck.id === null ? 'New deck' : 'Edit deck'}
            description={isInUse ? 'In use: the room gets your changes too.' : undefined}
            footer={footer}
        >
            <div className="dk-editor" data-reduced={isMotionReduced ? '' : undefined}>
                {/* First, so opening the sheet doesn't focus the name and bring up a phone's keyboard. */}
                <button type="button" className="icon-btn dk-editor__close" aria-label="Close" onClick={requestClose}>
                    <CloseIcon />
                </button>
                <div className="dk-editor__deck">
                    <DeckFan options={options} />
                    <input
                        ref={nameRef}
                        className="field"
                        value={name}
                        onChange={changeName}
                        placeholder="Deck name"
                        aria-label="Deck name"
                        maxLength={LIMITS.PRESET_NAME_MAX}
                        autoComplete="off"
                        enterKeyHint="done"
                    />
                    <DeckChart options={options} />
                </div>
                <div className="dk-editor__cards">
                    <section aria-label="Numbers">
                        <h3 className="tiny mb-2">Numbers</h3>
                        <ul className="dk-counts">
                            {NUMBER_KEYS.map((key) => (
                                <CardCount key={key} cardKey={key} count={counts[key] ?? 0} roomLeft={roomLeft} onChange={changeCount} />
                            ))}
                        </ul>
                    </section>
                    <section className="mt-5" aria-label="Action cards">
                        <h3 className="tiny mb-2">Action cards</h3>
                        <div className="dk-action-card">
                            <ul className="dk-counts">
                                <CardCount cardKey="SWAP" count={counts.SWAP ?? 0} roomLeft={roomLeft} onChange={changeCount} />
                            </ul>
                            <p>
                                <strong>Swap</strong>
                                Play on the Action pile to redraw any number of cards from your hand. Your turn continues.
                            </p>
                        </div>
                    </section>
                    <section ref={specialRef} tabIndex={-1} aria-label="Special cards" className="mt-5">
                        <h3 className="tiny mb-2">Special cards</h3>
                        <CardMaker counts={counts} isFull={roomLeft === 0} onAdd={(key) => changeCount(key, (counts[key] ?? 0) + 1)} />
                        <ul className="dk-counts">
                            {/* Every deck counts the +1, so it is always listed and can't be removed. */}
                            <CardCount cardKey="PLUS_1" count={counts.PLUS_1 ?? 0} roomLeft={roomLeft} onChange={changeCount} />
                            {specialCardsIn(counts).map(({ key }) => (
                                <CardCount key={key} cardKey={key} count={counts[key]} roomLeft={roomLeft} onChange={changeCount} onRemove={removeCard} />
                            ))}
                        </ul>
                    </section>
                </div>
            </div>
            <ConfirmSheet
                open={isLeaving}
                onOpenChange={setIsLeaving}
                title="Discard your changes?"
                description={deck.id === null ? 'This deck is not saved yet.' : `“${deck.name}” stays as it was.`}
                confirmLabel="Discard"
                cancelLabel="Keep editing"
                isDanger
                onConfirm={onClose}
            />
        </Sheet>
    );
}
