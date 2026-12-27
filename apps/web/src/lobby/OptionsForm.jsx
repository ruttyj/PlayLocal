// A game's options as a form, generated from its defaultOptions (B2): a stepper for numbers
// (with "Auto" for a null default), a switch for booleans, a segmented control for choices and a
// text field otherwise. An object option is left to the plugin's own OptionsEditor. Each change is sent at once as setOptions, which also clears ready marks.
import { formatOptionValue, optionFields, stepValue } from './lobbyLogic.js';

/** `children` replaces the number between the buttons, for a form that lets it be typed. */
export function Stepper({ field, onChange, disabled, children }) {
    const isAtMin = field.value !== null && field.value <= field.min;
    const isAtMax = field.value !== null && field.value >= field.max;
    return (
        <span className="flex items-center gap-1 rounded-sm bg-ink-1 p-[3px]">
            {field.nullable && (
                <button
                    type="button"
                    className={`rounded-[7px] px-3 py-1.5 text-sm font-bold ${field.value === null ? 'bg-ink-3 text-tx-0' : 'text-tx-2'}`}
                    aria-pressed={field.value === null}
                    disabled={disabled}
                    onClick={() => onChange(null)}
                >
                    {field.nullLabel}
                </button>
            )}
            <button
                type="button"
                className="grid h-8 w-8 place-items-center rounded-[7px] text-lg font-bold text-tx-1 disabled:opacity-30"
                aria-label={`Less ${field.label}`}
                disabled={disabled || isAtMin}
                onClick={() => onChange(stepValue(field, -1))}
            >
                −
            </button>
            {children ?? (
                <span className="min-w-[2.5ch] text-center font-display text-lg font-bold tabular-nums" aria-live="polite">
                    {field.value === null ? '–' : field.value}
                </span>
            )}
            <button
                type="button"
                className="grid h-8 w-8 place-items-center rounded-[7px] text-lg font-bold text-tx-1 disabled:opacity-30"
                aria-label={`More ${field.label}`}
                disabled={disabled || isAtMax}
                onClick={() => onChange(stepValue(field, 1))}
            >
                +
            </button>
        </span>
    );
}

function Toggle({ field, onChange, disabled }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={field.value}
            aria-label={field.label}
            disabled={disabled}
            onClick={() => onChange(!field.value)}
            className={`relative h-7 w-[46px] rounded-full transition-colors ${field.value ? 'bg-acc' : 'bg-ink-4'}`}
        >
            <span
                className={`absolute top-[3px] h-[22px] w-[22px] rounded-full bg-tx-0 transition-[left] ${field.value ? 'left-[21px]' : 'left-[3px]'}`}
            />
        </button>
    );
}

function Choice({ field, onChange, disabled }) {
    return (
        <span className="flex gap-[3px] rounded-sm bg-ink-1 p-[3px]" role="radiogroup" aria-label={field.label}>
            {field.choices.map((choice) => (
                <button
                    key={choice}
                    type="button"
                    role="radio"
                    aria-checked={field.value === choice}
                    disabled={disabled}
                    onClick={() => onChange(choice)}
                    className={`rounded-[7px] px-3 py-1.5 text-sm font-bold capitalize ${field.value === choice ? 'bg-ink-3 text-tx-0' : 'text-tx-2'}`}
                >
                    {choice}
                </button>
            ))}
        </span>
    );
}

function TextOption({ field, onChange, disabled }) {
    return (
        <input
            className="h-9 w-32 rounded-sm border border-hair-2 bg-ink-1 px-2.5 text-sm"
            defaultValue={field.value}
            aria-label={field.label}
            disabled={disabled}
            onBlur={(event) => {
                if (event.target.value !== field.value) {
                    onChange(event.target.value);
                }
            }}
        />
    );
}

const CONTROLS = { number: Stepper, toggle: Toggle, choice: Choice, text: TextOption };

/**
 * props: game (GameSummary with plugin), options (the room's), editable (host), onChange(key, value)
 * Read-only for non-hosts: the values as plain text.
 */
export function OptionsForm({ game, options, editable, onChange, disabled = false }) {
    const allFields = optionFields(game.defaultOptions, options, game.plugin?.options);
    const fields = allFields.filter((field) => field.kind !== 'custom');
    if (fields.length === 0) {
        return <p className="text-sm text-tx-2">{game.name} has no options.</p>;
    }

    return (
        <div className="glass divide-y divide-hair px-3.5">
            {fields.map((field) => {
                const Control = CONTROLS[field.kind];
                return (
                    <div key={field.key} className="flex min-h-[52px] items-center gap-3 py-2 text-[15px]">
                        <span className="flex-1">{field.label}</span>
                        {editable ? (
                            <Control field={field} disabled={disabled} onChange={(value) => onChange(field.key, value)} />
                        ) : (
                            <b className="font-display text-lg">{formatOptionValue(field)}</b>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
