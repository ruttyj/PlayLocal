// A small sheet that asks for one thing, a deck's name: to rename a deck, or to save the cards the
// room is playing. A name the server refuses keeps the sheet open with the reason.
import { useState } from 'react';
import { LIMITS } from '@play/protocol';
import { Sheet } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { tidyName } from './decks.js';

function DeckNameForm({ initialName, submitLabel, onSubmit }) {
    const [name, setName] = useState(initialName);
    const [problem, setProblem] = useState(null);
    const [isSaving, setIsSaving] = useState(false);
    const tidiedName = tidyName(name);

    async function submit(event) {
        event.preventDefault();
        if (tidiedName === '' || isSaving) {
            return;
        }

        setProblem(null);
        setIsSaving(true);
        try {
            await onSubmit(tidiedName);
        } catch (error) {
            setProblem(errorMessage(error));
        }
        setIsSaving(false);
    }

    return (
        <form className="flex flex-col gap-4 pb-1" onSubmit={submit}>
            <input
                className="field"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Deck name"
                aria-label="Deck name"
                aria-invalid={problem !== null}
                maxLength={LIMITS.PRESET_NAME_MAX}
                autoComplete="off"
                enterKeyHint="done"
            />
            {problem && (
                <p role="alert" className="-mt-2 text-sm text-bad">
                    {problem}
                </p>
            )}
            <button type="submit" className="btn-primary w-full" disabled={tidiedName === ''}>
                {isSaving ? 'Saving…' : submitLabel}
            </button>
        </form>
    );
}

/** props: open, title, description?, initialName, submitLabel, onSubmit(name) -> Promise that rejects with the reason, onClose */
export function DeckNameSheet({ open, title, description, onClose, ...form }) {
    return (
        <Sheet open={open} onOpenChange={(isOpen) => !isOpen && onClose()} title={title} description={description}>
            <DeckNameForm {...form} />
        </Sheet>
    );
}
