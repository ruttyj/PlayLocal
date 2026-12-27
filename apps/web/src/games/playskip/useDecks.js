// The player's decks and everything that can be done with one. Saving goes to the player's
// presets; using a deck goes to the room. They only meet when the deck in use is saved: the room
// then gets its new cards too.
import { useState } from 'react';
import { toast } from 'sonner';
import { LIMITS } from '@play/protocol';
import { replaceWilds } from '@play/game-playskip/special-cards';
import { errorMessage } from '@/api/http.js';
import { useCreatePreset, useDeletePreset, usePresets, useUpdatePreset } from '@/api/queries.js';
import {
    builtInDecks,
    copyName,
    dealtCards,
    deckInUse,
    deckOptions,
    isSameDeck,
    readPickedDeck,
    rememberPickedDeck,
    savedDecks,
} from './decks.js';

// Long enough to reach the toast's button with a keyboard.
const UNDO_MS = 10_000;

/**
 * props: gameId, options (the room's, complete), defaultOptions, onChange(changes) -> Promise.
 * Decks are { id, name, options: { stepCards, deck } }; an id of null is a deck not saved yet.
 */
export function useDecks({ gameId, options, defaultOptions, onChange }) {
    const { data: presets, isError, isFetching, refetch } = usePresets(gameId);
    const createPreset = useCreatePreset(gameId);
    const updatePreset = useUpdatePreset(gameId);
    const deletePreset = useDeletePreset(gameId);
    const [pickedId, setPickedId] = useState(readPickedDeck);
    const [switchingId, setSwitchingId] = useState(null);

    const builtIn = builtInDecks(defaultOptions);
    const saved = savedDecks(presets ?? [], defaultOptions);

    /** The room plays this deck from now on. */
    async function use(deck) {
        rememberPickedDeck(deck.id);
        setPickedId(deck.id);
        // The same cards again would only clear everyone's ready marks.
        if (isSameDeck(deck.options, options)) {
            return;
        }
        setSwitchingId(deck.id);
        await onChange(deck.options);
        setSwitchingId(null);
    }

    async function create(name, newOptions) {
        const answer = await createPreset.mutateAsync({ name, options: newOptions });
        return savedDecks(answer.presets, defaultOptions).find((deck) => deck.name === name);
    }

    async function update(id, name, newOptions) {
        try {
            const answer = await updatePreset.mutateAsync({ id, name, options: newOptions });
            return savedDecks(answer.presets, defaultOptions).find((deck) => deck.id === id);
        } catch (error) {
            // Deleted on another device meanwhile: what was made of it here is worth keeping.
            if (error.status === 404) {
                return create(name, newOptions);
            }
            throw error;
        }
    }

    /**
     * Saves a new deck or the changes to one, under a tidied name. Resolves to the deck as it is
     * saved, or rejects with the server's reason.
     */
    function save({ id, name, options: newOptions }) {
        return id === null ? create(name, newOptions) : update(id, name, newOptions);
    }

    /** Only the name is sent, so cards changed on another device stay. Rejects with the server's reason. */
    async function rename(deck, name) {
        await updatePreset.mutateAsync({ id: deck.id, name });
    }

    /** Resolves to the copy, or to null after a toast. */
    async function duplicate(deck) {
        if (createPreset.isPending) {
            return null;
        }
        const name = copyName(deck.name, saved.map((other) => other.name));
        try {
            return await create(name, deckOptions(dealtCards(deck.options)));
        } catch (error) {
            toast.error(errorMessage(error));
            return null;
        }
    }

    /** Deletes a deck and offers to undo it. Resolves to whether it is gone. */
    async function remove(deck, onRestored) {
        const isBeingDeleted = deletePreset.isPending && deletePreset.variables === deck.id;
        if (isBeingDeleted) {
            return false;
        }
        const preset = presets.find((candidate) => candidate.id === deck.id);
        try {
            await deletePreset.mutateAsync(deck.id);
        } catch (error) {
            toast.error(errorMessage(error));
            return false;
        }

        async function restore() {
            try {
                onRestored(await create(preset.name, replaceWilds(preset.options)));
            } catch (error) {
                // Such as a new deck with this name: the player can put that right, then try again.
                toast.error(errorMessage(error), { duration: UNDO_MS, action: { label: 'Try again', onClick: restore } });
            }
        }
        toast(`Deleted ${deck.name}`, { duration: UNDO_MS, action: { label: 'Undo', onClick: restore } });
        return true;
    }

    return {
        builtIn,
        saved,
        inUse: deckInUse([...builtIn, ...saved], options, pickedId),
        switchingId,
        isLoaded: presets !== undefined,
        isLoadingFailed: presets === undefined && isError && !isFetching,
        isFull: saved.length >= LIMITS.MAX_PRESETS_PER_GAME,
        reload: refetch,
        use,
        save,
        rename,
        duplicate,
        remove,
    };
}
