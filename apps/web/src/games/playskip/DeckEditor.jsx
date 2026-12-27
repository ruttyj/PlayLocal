// The host's deck editor in the lobby: the special cards they make up (an operation and an amount,
// such as ×3), how many of each card there are, advice on the balance, and the player's saved
// decks. A preset is the deck and whether the special cards are on; the stock size is not part of
// it. Each change goes to the room at once, like every other option.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
    MAX_AMOUNT,
    MAX_DECK_SIZE,
    OPERATIONS,
    parseSpecialKey,
    specialCardsIn,
    specialKey,
    specialLabel,
} from '@play/game-playskip/special-cards';
import { LIMITS } from '@play/protocol';
import { useDeletePreset, usePresets, useSavePreset } from '@/api/queries.js';
import { Stepper } from '@/lobby/OptionsForm.jsx';
import { balancedStepCards, deckSize, hasOnlyStepCards, missingNumbersWarning, specialCardWarnings } from './deckBalance.js';

/** 'NUMBER_7' -> '7', 'WILD' -> 'Wild' */
function ordinaryLabel(key) {
    return key === 'WILD' ? 'Wild' : key.replace('NUMBER_', '');
}

/** The part of the options a preset holds. */
function presetOptions({ stepCards, deck }) {
    return { stepCards, deck };
}

function isSameDeck(options, other) {
    return JSON.stringify(presetOptions(options)) === JSON.stringify(presetOptions(other));
}

// --- Presets --------------------------------------------------------------------

function PresetPill({ name, isChosen, disabled, onChoose, onDelete }) {
    return (
        <span className="flex items-center">
            <button type="button" className={isChosen ? 'pill-acc' : 'pill'} aria-pressed={isChosen} disabled={disabled} onClick={onChoose}>
                {name}
            </button>
            {onDelete && (
                <button type="button" className="grid h-8 w-8 place-items-center text-tx-2" aria-label={`Delete preset ${name}`} onClick={onDelete}>
                    ×
                </button>
            )}
        </span>
    );
}

function SavePreset({ presets, disabled, onSave }) {
    const [name, setName] = useState('');
    const trimmedName = name.trim();
    const isReplacing = presets.some((preset) => preset.name === trimmedName);

    function submit(event) {
        event.preventDefault();
        onSave(trimmedName, () => setName(''));
    }

    return (
        <form className="mt-2.5 flex gap-2" onSubmit={submit}>
            <input
                className="h-10 min-w-0 flex-1 rounded-sm border border-hair-2 bg-ink-1 px-2.5 text-sm"
                placeholder="Name this deck"
                aria-label="Preset name"
                maxLength={LIMITS.PRESET_NAME_MAX}
                value={name}
                onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className="btn-ghost btn-sm" disabled={disabled || trimmedName === ''}>
                {isReplacing ? 'Replace' : 'Save'}
            </button>
        </form>
    );
}

function Presets({ gameId, options, defaultOptions, disabled, onChange }) {
    const { data: presets = [], isError } = usePresets(gameId);
    const savePreset = useSavePreset(gameId);
    const deletePreset = useDeletePreset(gameId);

    function save(name, onSaved) {
        savePreset.mutate({ name, options: presetOptions(options) }, { onSuccess: onSaved });
    }

    function remove(preset) {
        const undo = () => savePreset.mutate({ name: preset.name, options: preset.options });
        deletePreset.mutate(preset.id, {
            onSuccess: () => toast(`Deleted ${preset.name}`, { action: { label: 'Undo', onClick: undo } }),
        });
    }

    return (
        <section aria-label="Deck presets">
            <div className="flex flex-wrap items-center gap-1.5">
                <PresetPill
                    name="Standard"
                    isChosen={isSameDeck(options, defaultOptions)}
                    disabled={disabled}
                    onChoose={() => onChange(presetOptions(defaultOptions))}
                />
                {presets.map((preset) => (
                    <PresetPill
                        key={preset.id}
                        name={preset.name}
                        isChosen={isSameDeck(options, preset.options)}
                        disabled={disabled}
                        onChoose={() => onChange(preset.options)}
                        onDelete={() => remove(preset)}
                    />
                ))}
            </div>
            {isError && <p className="mt-2 text-xs text-tx-2">Couldn&apos;t load your saved decks.</p>}
            {/* Not while a change is on its way: the preset would be saved without it. */}
            <SavePreset presets={presets} disabled={disabled || savePreset.isPending} onSave={save} />
        </section>
    );
}

// --- Warnings -------------------------------------------------------------------

function DeckWarnings({ options, disabled, onBalance }) {
    const specialWarnings = specialCardWarnings(options);
    const missingNumbers = missingNumbersWarning(options.deck);
    return (
        <div role="status">
            {missingNumbers && <p className="mt-2.5 text-sm text-warn">{missingNumbers}</p>}
            {specialWarnings.map((warning) => (
                <p key={warning} className="mt-2.5 text-sm text-warn">
                    {warning}
                </p>
            ))}
            {specialWarnings.length > 0 && hasOnlyStepCards(options.deck) && (
                <button type="button" className="pill-acc mt-2" disabled={disabled} onClick={onBalance}>
                    Balance +2 and −1
                </button>
            )}
        </div>
    );
}

// --- Counts ---------------------------------------------------------------------

/**
 * A count as a field between the stepper's buttons, so a large one can be typed. It is sent on
 * Enter or on leaving the field; anything over the most there is room for becomes that.
 */
function CountInput({ field, disabled, onChange }) {
    // What has been typed, or null to show the count the room has.
    const [draft, setDraft] = useState(null);

    // The room has answered, whether it took the count or refused it.
    useEffect(() => {
        if (!disabled) {
            setDraft(null);
        }
    }, [disabled]);

    function send() {
        if (draft === null || disabled) {
            return;
        }

        const count = Math.min(Number(draft), field.max);
        if (draft === '' || count === field.value) {
            setDraft(null);
            return;
        }
        onChange(count);
    }

    return (
        <>
            <input
                className="h-8 w-12 rounded-[7px] border border-hair-2 bg-ink-2 text-center font-display text-lg font-bold tabular-nums disabled:opacity-60"
                inputMode="numeric"
                enterKeyHint="done"
                maxLength={String(MAX_DECK_SIZE).length}
                aria-label={field.label}
                value={draft ?? field.value}
                // The field just typed in keeps the focus, and a phone's keyboard, while its count is sent.
                disabled={disabled && draft === null}
                readOnly={disabled}
                onFocus={(event) => event.target.select()}
                onChange={(event) => setDraft(event.target.value.replace(/\D/g, ''))}
                onBlur={send}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                        send();
                    }
                }}
            />
            <span className="sr-only" aria-live="polite">
                {field.value}
            </span>
        </>
    );
}

/** One card and its copies. `roomLeft` is how many more cards the deck can take; children follow the count. */
function CountRow({ label, count, roomLeft, disabled, onChange, children }) {
    const field = { label: `${label} cards`, value: count, min: 0, max: count + roomLeft, step: 1 };
    return (
        <div className="flex min-h-[48px] items-center gap-2 py-1.5 text-[15px]">
            <span className="flex-1">{label}</span>
            <Stepper field={field} disabled={disabled} onChange={onChange}>
                <CountInput field={field} disabled={disabled} onChange={onChange} />
            </Stepper>
            {children}
        </div>
    );
}

// --- Special cards --------------------------------------------------------------

/** Makes up a card from an operation and an amount. The browser's own checks keep the amount in range. */
function AddSpecialCard({ disabled, onAdd }) {
    const [operation, setOperation] = useState(Object.keys(OPERATIONS)[0]);
    const [amount, setAmount] = useState('');

    function submit(event) {
        event.preventDefault();
        onAdd(specialKey({ operation, amount: Number(amount) }));
        setAmount('');
    }

    return (
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={submit}>
            <select
                className="h-10 min-w-[110px] flex-1 rounded-sm border border-hair-2 bg-ink-1 px-2 text-base"
                aria-label="Operation"
                value={operation}
                onChange={(event) => setOperation(event.target.value)}
            >
                {Object.entries(OPERATIONS).map(([name, { symbol }]) => (
                    <option key={name} value={name}>
                        {symbol} {name.toLowerCase().replaceAll('_', ' ')}
                    </option>
                ))}
            </select>
            <input
                className="h-10 w-[72px] rounded-sm border border-hair-2 bg-ink-1 px-2.5 text-base"
                type="number"
                inputMode="numeric"
                min="1"
                max={MAX_AMOUNT}
                required
                placeholder={`1–${MAX_AMOUNT}`}
                aria-label="Amount"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
            />
            <button type="submit" className="btn-ghost btn-sm" disabled={disabled}>
                Add card
            </button>
        </form>
    );
}

/** The special cards in the deck, each with its copies, and the form that adds one. */
function SpecialCards({ deck, roomLeft, disabled, onChangeCount, onRemove }) {
    const sectionRef = useRef(null);

    function remove(key) {
        // The button goes with its card, so the focus moves to the section it was in.
        sectionRef.current.focus({ preventScroll: true });
        onRemove(key);
    }

    return (
        <section ref={sectionRef} tabIndex={-1} aria-label="Special cards" className="mt-3">
            <div className="tiny">Special cards</div>
            {/* Adding a card the deck already has puts in one more of it. */}
            <AddSpecialCard disabled={disabled || roomLeft === 0} onAdd={(key) => onChangeCount(key, (deck[key] ?? 0) + 1)} />
            <div className="mt-1 divide-y divide-hair">
                {specialCardsIn(deck).map(({ key, ...card }) => (
                    <CountRow
                        key={key}
                        label={specialLabel(card)}
                        count={deck[key]}
                        roomLeft={roomLeft}
                        disabled={disabled}
                        onChange={(count) => onChangeCount(key, count)}
                    >
                        <button
                            type="button"
                            className="btn-ghost btn-sm"
                            aria-label={`Remove ${specialLabel(card)} cards`}
                            disabled={disabled}
                            onClick={() => remove(key)}
                        >
                            Remove
                        </button>
                    </CountRow>
                ))}
            </div>
        </section>
    );
}

// --- Editor ---------------------------------------------------------------------

/**
 * Everything is disabled while the room answers a change, which takes the focus off the control
 * that made it. This gives it back afterwards, so a keyboard can carry on from there.
 */
function useFocusKept(isDisabled) {
    const focusedRef = useRef(null);
    useLayoutEffect(() => {
        if (isDisabled) {
            focusedRef.current = document.activeElement;
        } else if (document.activeElement === document.body) {
            focusedRef.current?.focus({ preventScroll: true });
        }
    }, [isDisabled]);
}

/** props: gameId, options (the room's, complete), defaultOptions, disabled, onChange(changes) */
export function DeckEditor({ gameId, options, defaultOptions, disabled, onChange }) {
    const { deck, stepCards } = options;
    const size = deckSize(options);
    const roomLeft = MAX_DECK_SIZE - size;
    const ordinaryKeys = Object.keys(defaultOptions.deck).filter((key) => parseSpecialKey(key) === null);
    useFocusKept(disabled);

    // Always lists the cards in the same order, because presets and the lobby compare decks as JSON.
    function changeDeck(nextDeck) {
        const orderedDeck = {};
        for (const key of [...ordinaryKeys, ...specialCardsIn(nextDeck).map((card) => card.key)]) {
            orderedDeck[key] = nextDeck[key];
        }
        onChange({ deck: orderedDeck });
    }

    function changeCount(key, count) {
        changeDeck({ ...deck, [key]: count });
    }

    function removeCard(key) {
        const nextDeck = { ...deck };
        delete nextDeck[key];
        changeDeck(nextDeck);
    }

    return (
        <div className="glass mt-3 p-3.5">
            <Presets gameId={gameId} options={options} defaultOptions={defaultOptions} disabled={disabled} onChange={onChange} />
            <DeckWarnings options={options} disabled={disabled} onBalance={() => changeDeck({ ...deck, ...balancedStepCards(deck) })} />
            {stepCards && (
                <SpecialCards deck={deck} roomLeft={roomLeft} disabled={disabled} onChangeCount={changeCount} onRemove={removeCard} />
            )}
            <details className="mt-3">
                <summary className="cursor-pointer text-[15px]" aria-live="polite">
                    Edit deck · {size} cards{roomLeft === 0 && ' (full)'}
                </summary>
                <div className="mt-1 divide-y divide-hair">
                    {ordinaryKeys.map((key) => (
                        <CountRow
                            key={key}
                            label={ordinaryLabel(key)}
                            count={deck[key]}
                            roomLeft={roomLeft}
                            disabled={disabled}
                            onChange={(count) => changeCount(key, count)}
                        />
                    ))}
                </div>
            </details>
        </div>
    );
}
