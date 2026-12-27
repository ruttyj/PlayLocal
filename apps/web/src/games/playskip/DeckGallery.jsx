// The host's decks in the game sheet: a tile per deck, the built-in ones first, with everything
// that can be done with it. Making and changing a deck happens in the DeckEditor.
import { useEffect, useRef, useState } from 'react';
import { LIMITS } from '@play/protocol';
import { useIsMotionReduced } from '@play/ui-kit';
import { CheckIcon, CopyIcon, PencilIcon, PlusIcon, TagIcon, TrashIcon } from '@/components/icons.jsx';
import { DeckEditor } from './DeckEditor.jsx';
import { DeckNameSheet } from './DeckNameSheet.jsx';
import { DeckChart, DeckFan } from './DeckPicture.jsx';
import { deckSize } from './deckBalance.js';
import { dealtCards, deckOptions } from './decks.js';
import { useDecks } from './useDecks.js';
import './decks.css';

// --- Tiles ------------------------------------------------------------------------

function DeckAction({ Icon, label, deck, ...rest }) {
    return (
        <button type="button" className="dk-action" aria-label={`${label} ${deck.name}`} {...rest}>
            <Icon />
            {label}
        </button>
    );
}

/** Stays a button once the deck is in use, so the focus is not lost with it. */
function UseAction({ deck, isInUse, isSwitching, onUse }) {
    const label = isInUse ? 'In use' : 'Use';
    return (
        <button
            type="button"
            className="dk-action dk-action--use"
            aria-label={`${label} ${deck.name}`}
            aria-disabled={isInUse}
            aria-busy={isSwitching}
            onClick={() => onUse(deck)}
        >
            {isInUse && <CheckIcon />}
            {label}
        </button>
    );
}

/**
 * One deck: its picture, name, size and chart, with its actions as children. `reveal` is set to a
 * new { takesFocus } to bring the tile into view after the deck was made or renamed.
 */
function DeckTile({ deck, detail, isInUse = false, isUnsaved = false, reveal = null, children }) {
    const tileRef = useRef(null);
    const isMotionReduced = useIsMotionReduced();

    useEffect(() => {
        if (reveal === null) {
            return;
        }
        if (reveal.takesFocus) {
            tileRef.current.focus({ preventScroll: true });
        }
        tileRef.current.scrollIntoView({ block: 'nearest', behavior: isMotionReduced ? 'auto' : 'smooth' });
    }, [reveal, isMotionReduced]);

    return (
        <li
            ref={tileRef}
            className="dk-deck"
            tabIndex={-1}
            aria-label={deck.name}
            aria-current={isInUse}
            data-unsaved={isUnsaved ? '' : undefined}
            data-revealed={reveal === null ? undefined : ''}
        >
            <div className="dk-deck__top">
                <DeckFan options={deck.options} />
                <div className="min-w-0 flex-1">
                    <h4 className="dk-deck__name">{deck.name}</h4>
                    <p className="dk-deck__size">
                        <b>{deckSize(deck.options)}</b> cards
                    </p>
                    {detail && <p className="dk-deck__detail">{detail}</p>}
                </div>
            </div>
            <DeckChart options={deck.options} />
            <div className="dk-deck__actions">{children}</div>
        </li>
    );
}

// --- The player's own decks: loading, failed, none yet --------------------------------

function DeckSkeletons() {
    return (
        <div className="dk-decks__grid" role="status">
            <span className="sr-only">Loading your decks</span>
            <div className="skeleton h-[190px]" />
            <div className="skeleton h-[190px]" />
        </div>
    );
}

function DecksProblem({ onRetry }) {
    return (
        <div className="dk-decks__notice" role="alert">
            <p>Couldn&apos;t load your saved decks.</p>
            <button type="button" className="btn-ghost btn-sm h-11" onClick={onRetry}>
                Try again
            </button>
        </div>
    );
}

function NoDecksYet({ onNew }) {
    return (
        <div className="dk-decks__notice">
            <p>
                <b>No decks of your own yet.</b> Duplicate a built-in one and change it, or start a new one.
            </p>
            <button type="button" className="btn-ghost btn-sm h-11" onClick={onNew}>
                Make your first deck
            </button>
        </div>
    );
}

// --- Gallery ------------------------------------------------------------------------

/** props: gameId, options (the room's, complete), defaultOptions, onChange(changes) -> Promise */
export function DeckGallery(props) {
    const decks = useDecks(props);
    const { inUse, isFull } = decks;
    // The deck in the editor. It stays while the sheet slides away; a new visit starts a new draft.
    const [editor, setEditor] = useState({ isOpen: false, visit: 0, deck: null });
    const [renaming, setRenaming] = useState(null);
    const [isNamingRoomDeck, setIsNamingRoomDeck] = useState(false);
    const [reveal, setReveal] = useState(null);
    const headingRef = useRef(null);
    const isMotionReduced = useIsMotionReduced();
    const roomDeck = { id: null, name: 'Unsaved deck', options: deckOptions(dealtCards(props.options)) };
    const isRoomDeckUnsaved = decks.isLoaded && inUse === null;

    function openEditor(deck) {
        setEditor(({ visit }) => ({ isOpen: true, visit: visit + 1, deck }));
    }

    function closeEditor() {
        setEditor((current) => ({ ...current, isOpen: false }));
    }

    function openNewDeck() {
        openEditor({ id: null, name: '', options: decks.builtIn[0].options });
    }

    async function saveFromEditor(draft, { andUse }) {
        const deck = await decks.save({ id: editor.deck.id, ...draft });
        if (andUse) {
            decks.use(deck);
        }
        closeEditor();
        setReveal({ id: deck.id, takesFocus: editor.deck.id === null });
    }

    async function rename(name) {
        await decks.rename(renaming, name);
        setRenaming(null);
        setReveal({ id: renaming.id, takesFocus: false });
    }

    async function saveRoomDeck(name) {
        const deck = await decks.save({ ...roomDeck, name });
        decks.use(deck);
        setIsNamingRoomDeck(false);
        setReveal({ id: deck.id, takesFocus: true });
    }

    async function duplicate(deck) {
        const copy = await decks.duplicate(deck);
        if (copy !== null) {
            setReveal({ id: copy.id, takesFocus: true });
        }
    }

    async function remove(deck) {
        const isGone = await decks.remove(deck, (restored) => setReveal({ id: restored.id, takesFocus: true }));
        if (isGone) {
            // The button went with its tile.
            headingRef.current?.focus({ preventScroll: true });
        }
    }

    function tileProps(deck) {
        return { deck, isInUse: deck.id === inUse?.id, reveal: reveal?.id === deck.id ? reveal : null };
    }

    function renderUse(deck) {
        return <UseAction deck={deck} isInUse={deck.id === inUse?.id} isSwitching={deck.id === decks.switchingId} onUse={decks.use} />;
    }

    function renderDuplicate(deck) {
        return <DeckAction Icon={CopyIcon} label="Duplicate" deck={deck} disabled={isFull} onClick={() => duplicate(deck)} />;
    }

    return (
        <section aria-label="Decks" data-reduced={isMotionReduced ? '' : undefined}>
            <div className="dk-decks__header">
                <div className="min-w-0 flex-1">
                    <h3 className="display text-[22px] leading-none">Decks</h3>
                    {(inUse !== null || isRoomDeckUnsaved) && (
                        <p className="mt-1.5 text-sm text-tx-1">
                            In use: <b className="text-acc">{inUse?.name ?? roomDeck.name}</b>
                        </p>
                    )}
                </div>
                <button type="button" className="btn-ghost btn-sm h-11" disabled={isFull} onClick={openNewDeck}>
                    <PlusIcon size={16} /> New deck
                </button>
            </div>
            {isFull && (
                <p className="mb-3.5 text-sm text-tx-1">
                    You have {LIMITS.MAX_PRESETS_PER_GAME} decks, the most you can keep. Delete one to make room for another.
                </p>
            )}

            <ul className="dk-decks__grid" aria-label={isRoomDeckUnsaved ? 'Unsaved and built-in decks' : 'Built-in decks'}>
                {isRoomDeckUnsaved && (
                    <DeckTile deck={roomDeck} detail="The room plays these cards. Save them to keep them." isInUse isUnsaved>
                        <button type="button" className="dk-action dk-action--use" disabled={isFull} onClick={() => setIsNamingRoomDeck(true)}>
                            Save this deck
                        </button>
                    </DeckTile>
                )}
                {decks.builtIn.map((deck) => (
                    <DeckTile key={deck.id} {...tileProps(deck)} detail="Built in">
                        {renderUse(deck)}
                        {renderDuplicate(deck)}
                    </DeckTile>
                ))}
            </ul>

            <h3 ref={headingRef} tabIndex={-1} className="tiny dk-decks__yours">
                Your decks{decks.saved.length > 0 && ` · ${decks.saved.length} of ${LIMITS.MAX_PRESETS_PER_GAME}`}
            </h3>
            {decks.saved.length > 0 && (
                <ul className="dk-decks__grid" aria-label="Your decks">
                    {decks.saved.map((deck) => (
                        <DeckTile key={deck.id} {...tileProps(deck)}>
                            {renderUse(deck)}
                            <DeckAction Icon={PencilIcon} label="Edit" deck={deck} onClick={() => openEditor(deck)} />
                            <DeckAction Icon={TagIcon} label="Rename" deck={deck} onClick={() => setRenaming(deck)} />
                            {renderDuplicate(deck)}
                            <DeckAction Icon={TrashIcon} label="Delete" deck={deck} onClick={() => remove(deck)} />
                        </DeckTile>
                    ))}
                </ul>
            )}
            {!decks.isLoaded && !decks.isLoadingFailed && <DeckSkeletons />}
            {decks.isLoadingFailed && <DecksProblem onRetry={decks.reload} />}
            {decks.isLoaded && decks.saved.length === 0 && <NoDecksYet onNew={openNewDeck} />}

            {editor.deck && (
                <DeckEditor
                    key={editor.visit}
                    open={editor.isOpen}
                    deck={editor.deck}
                    isInUse={editor.deck.id !== null && editor.deck.id === inUse?.id}
                    onSave={saveFromEditor}
                    onClose={closeEditor}
                />
            )}
            <DeckNameSheet
                open={renaming !== null}
                title={`Rename ${renaming?.name}`}
                initialName={renaming?.name}
                submitLabel="Rename"
                onSubmit={rename}
                onClose={() => setRenaming(null)}
            />
            <DeckNameSheet
                open={isNamingRoomDeck}
                title="Save this deck"
                description="Give the room's cards a name, to use them again."
                initialName=""
                submitLabel="Save"
                onSubmit={saveRoomDeck}
                onClose={() => setIsNamingRoomDeck(false)}
            />
        </section>
    );
}
