// B1: the name sheet over the live lobby. One field and one tap: POST /api/identity sets the
// identity cookie (with a pending host token, the host cookie too), then the caller goes on.
import { useState } from 'react';
import { LIMITS } from '@play/protocol';
import { Sheet } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { useSaveIdentity } from '@/api/queries.js';
import { capitalizeWords } from '@/identity/displayName.js';
import { clearPendingHostToken, getPendingHostToken } from '@/identity/hostToken.js';

/**
 * Capitalises each word of the field's text and returns it. autoCapitalize only asks phone
 * keyboards to do this; desktop browsers ignore it. The field is updated here, with the caret
 * put back, because when React sets a new value it moves the caret to the end, and that would
 * jump while someone fixes an earlier letter.
 */
function capitalizeInPlace(input) {
    const capitalized = capitalizeWords(input.value);
    if (capitalized !== input.value) {
        const { selectionStart, selectionEnd } = input;
        input.value = capitalized;
        input.setSelectionRange(selectionStart, selectionEnd);
    }
    return capitalized;
}

/**
 * props:
 *   open          shown while the caller has no name
 *   title         'Join Mia's room'
 *   submitLabel   'Take a seat'
 *   suggestedName pre-filled (the last name used)
 *   onSaved(identity)
 *   onDismiss?    makes the sheet closable (scrim, Escape, drag); without it the name can't be skipped
 */
export function NameSheet({
    open,
    title,
    description = 'Pick a name your friends will recognise.',
    submitLabel,
    suggestedName = '',
    onSaved,
    onDismiss,
}) {
    const [name, setName] = useState(suggestedName);
    const [error, setError] = useState(null);
    const saveIdentity = useSaveIdentity();
    const trimmed = name.trim();
    const isValid = trimmed.length >= LIMITS.DISPLAY_NAME_MIN && trimmed.length <= LIMITS.DISPLAY_NAME_MAX;

    async function handleSubmit(event) {
        event.preventDefault();
        if (!isValid || saveIdentity.isPending) {
            return;
        }

        setError(null);
        const body = { displayName: trimmed };
        const hostToken = getPendingHostToken();
        if (hostToken) {
            body.hostToken = hostToken;
        }
        try {
            const identity = await saveIdentity.mutateAsync(body);
            if (hostToken) {
                clearPendingHostToken();
            }
            onSaved?.(identity);
        } catch (saveError) {
            // A refused host token would block naming forever: drop it and let them retry as a guest.
            if (hostToken && saveError.status === 403) {
                clearPendingHostToken();
                setError('That host link has expired. Try again to join as a guest.');
                return;
            }
            setError(errorMessage(saveError));
        }
    }

    function handleOpenChange(isOpen) {
        if (!isOpen && onDismiss) {
            onDismiss();
        }
    }

    return (
        <Sheet open={open} onOpenChange={handleOpenChange} dismissible={Boolean(onDismiss)} title={title} description={description}>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4 pb-1">
                <input
                    className="field"
                    value={name}
                    onChange={(event) => setName(capitalizeInPlace(event.target))}
                    placeholder="Your name"
                    aria-label="Your name"
                    maxLength={LIMITS.DISPLAY_NAME_MAX}
                    autoComplete="nickname"
                    autoCapitalize="words"
                    enterKeyHint="go"
                    autoFocus
                />
                {error && (
                    <p role="alert" className="-mt-2 text-sm text-bad">
                        {error}
                    </p>
                )}
                <button type="submit" className="btn-primary w-full" disabled={!isValid || saveIdentity.isPending}>
                    {saveIdentity.isPending ? 'Saving…' : submitLabel}
                </button>
            </form>
        </Sheet>
    );
}
