// The host's deck editor in the lobby: how many of each card there are, warnings when the +2 and
// −1 cards are off balance, and the player's saved decks. A preset is the deck and whether the
// step cards are on; the stock size is not part of it. Each change goes to the room at once, like
// every other option.
import { useState } from 'react';
import { toast } from 'sonner';
import { LIMITS } from '@play/protocol';
import { useDeletePreset, usePresets, useSavePreset } from '@/api/queries.js';
import { Stepper } from '@/lobby/OptionsForm.jsx';
import { balancedStepCards, deckSize, missingNumbersWarning, stepCardWarnings } from './deckBalance.js';

const MAX_COPIES = 40;
const SPECIAL_LABELS = { WILD: 'Wild', PLUS_2: '+2', MINUS_1: '−1' };
const STEP_KEYS = ['PLUS_2', 'MINUS_1'];

function labelOf(key) {
    return SPECIAL_LABELS[key] ?? key.replace('NUMBER_', '');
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

function SavePreset({ presets, isSaving, onSave }) {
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
            <button type="submit" className="btn-ghost btn-sm" disabled={isSaving || trimmedName === ''}>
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
            <SavePreset presets={presets} isSaving={savePreset.isPending} onSave={save} />
        </section>
    );
}

// --- Warnings -------------------------------------------------------------------

function DeckWarnings({ options, disabled, onBalance }) {
    const stepWarnings = stepCardWarnings(options);
    const missingNumbers = missingNumbersWarning(options.deck);
    return (
        <div role="status">
            {missingNumbers && <p className="mt-2.5 text-sm text-warn">{missingNumbers}</p>}
            {stepWarnings.map((warning) => (
                <p key={warning} className="mt-2.5 text-sm text-warn">
                    {warning}
                </p>
            ))}
            {stepWarnings.length > 0 && (
                <button type="button" className="pill-acc mt-2" disabled={disabled} onClick={onBalance}>
                    Balance +2 and −1
                </button>
            )}
        </div>
    );
}

// --- Editor ---------------------------------------------------------------------

/** props: gameId, options (the room's, complete), defaultOptions, disabled, onChange(changes) */
export function DeckEditor({ gameId, options, defaultOptions, disabled, onChange }) {
    const { deck, stepCards } = options;
    const keys = Object.keys(defaultOptions.deck).filter((key) => stepCards || !STEP_KEYS.includes(key));

    function changeCounts(counts) {
        onChange({ deck: { ...deck, ...counts } });
    }

    return (
        <div className="glass mt-3 p-3.5">
            <Presets gameId={gameId} options={options} defaultOptions={defaultOptions} disabled={disabled} onChange={onChange} />
            <DeckWarnings options={options} disabled={disabled} onBalance={() => changeCounts(balancedStepCards(deck))} />
            <details className="mt-3">
                <summary className="cursor-pointer text-[15px]">Edit deck · {deckSize(options)} cards</summary>
                <div className="mt-1 divide-y divide-hair">
                    {keys.map((key) => (
                        <div key={key} className="flex min-h-[48px] items-center gap-3 py-1.5 text-[15px]">
                            <span className="flex-1">{labelOf(key)}</span>
                            <Stepper
                                field={{ label: `${labelOf(key)} cards`, value: deck[key], min: 0, max: MAX_COPIES, step: 1 }}
                                disabled={disabled}
                                onChange={(count) => changeCounts({ [key]: count })}
                            />
                        </div>
                    ))}
                </div>
            </details>
        </div>
    );
}
