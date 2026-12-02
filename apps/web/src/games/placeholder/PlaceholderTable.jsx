// A stand-in table for any game until its real one is built (Phase 3C–3E): the players with the
// turn marked, the moves this seat may make as buttons, a JSON composer for commands that need
// fields, the last events and the raw view. Crude, but a whole match can be played with it.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Seat, Sheet, ZoneTransitionProvider, useZoneTransitions } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';

/** The player id whose turn it is, from the view shapes the games use, or null. */
export function turnPlayerOf(view) {
    return view?.turn?.playerId ?? view?.round?.turnPlayerId ?? null;
}

/** A short label for a legal move from GameDefinition.legalMoves (when the server sends them). */
export function moveLabel(move) {
    if (move.label) {
        return move.label;
    }
    const { type, ...fields } = move.command ?? {};
    const details = Object.entries(fields).map(([key, value]) => `${key} ${JSON.stringify(value)}`);
    return [type, ...details].join(' · ');
}

// --- Pieces -----------------------------------------------------------------

function PlayerStrip({ players, turnPlayerId }) {
    return (
        <div className="flex justify-around gap-1 overflow-x-auto py-2">
            {players.map((player) => (
                <Seat
                    key={player.seat}
                    playerId={player.seat}
                    name={player.name}
                    color={player.color}
                    offline={!player.online}
                    isMe={player.isMe}
                    isTurn={turnPlayerId === player.seat}
                    size="sm"
                />
            ))}
        </div>
    );
}

/**
 * A send button and an edit button for one command. Moves with `picks` already carry a suggested
 * choice, so sending them as they are is legal; editing lets the player choose other cards.
 */
function SplitButton({ label, command, onSend, onCompose, disabled }) {
    return (
        <span className="inline-flex max-w-full overflow-hidden rounded-sm">
            <button type="button" className="btn-primary btn-sm truncate rounded-r-none" disabled={disabled} onClick={() => onSend(command)}>
                {label}
            </button>
            <button
                type="button"
                className="btn-ghost btn-sm rounded-l-none border-l-0 px-2.5 font-mono"
                aria-label={`Edit ${label}`}
                disabled={disabled}
                onClick={() => onCompose(command)}
            >
                {'{…}'}
            </button>
        </span>
    );
}

// Every MatchUpdate carries legalMoves (complete commands); legalActions (bare types) is the
// fallback for a server without them.
function MoveButtons({ match, onSend, onCompose, disabled }) {
    let moves;
    if (Array.isArray(match.legalMoves)) {
        moves = match.legalMoves.map((move) => ({ label: moveLabel(move), command: move.command }));
    } else {
        moves = match.legalActions.map((type) => ({ label: type, command: { type } }));
    }

    return (
        <div className="flex flex-wrap gap-2">
            {moves.map((move, index) => (
                <SplitButton key={index} label={move.label} command={move.command} disabled={disabled} onSend={onSend} onCompose={onCompose} />
            ))}
        </div>
    );
}

function CommandComposer({ draft, onChange, onClose, onSend, isSending }) {
    let parseError = null;
    try {
        JSON.parse(draft ?? '');
    } catch (error) {
        parseError = error.message;
    }

    return (
        <Sheet
            open={draft !== null}
            onOpenChange={(open) => !open && onClose()}
            title="Write a command"
            description="The server sets your player id; add the fields the command needs."
            footer={
                <button type="button" className="btn-primary w-full" disabled={Boolean(parseError) || isSending} onClick={onSend}>
                    Send command
                </button>
            }
        >
            <textarea
                className="field h-48 resize-none py-3 font-mono text-sm"
                value={draft ?? ''}
                spellCheck={false}
                aria-label="Command JSON"
                onChange={(event) => onChange(event.target.value)}
            />
            {parseError && <p className="mt-2 text-xs text-bad">{parseError}</p>}
        </Sheet>
    );
}

function JsonBlock({ title, value, defaultOpen = false }) {
    return (
        <details className="glass overflow-hidden" open={defaultOpen}>
            <summary className="cursor-pointer select-none px-3.5 py-2.5 text-sm font-semibold text-tx-1">{title}</summary>
            <pre className="max-h-[50vh] overflow-auto border-t border-hair px-3.5 py-2.5 text-[11px] leading-snug text-tx-1">
                {JSON.stringify(value, null, 2)}
            </pre>
        </details>
    );
}

// --- Table --------------------------------------------------------------------

function useCommandSender(sendCommand) {
    const [isSending, setIsSending] = useState(false);

    async function send(command) {
        setIsSending(true);
        try {
            await sendCommand(command);
            return true;
        } catch (error) {
            toast.error(errorMessage(error));
            return false;
        } finally {
            setIsSending(false);
        }
    }

    return { send, isSending };
}

function TableBody({ match, players, sendCommand, readOnly }) {
    const [draft, setDraft] = useState(null);
    const { send, isSending } = useCommandSender(sendCommand);
    useZoneTransitions(match.events, { perPlayerKinds: ['hand'] });

    const turnPlayerId = turnPlayerOf(match.view);
    const moveCount = Array.isArray(match.legalMoves) ? match.legalMoves.length : match.legalActions.length;
    const isMyMove = moveCount > 0 && !readOnly;

    async function sendDraft() {
        const isSent = await send(JSON.parse(draft));
        if (isSent) {
            setDraft(null);
        }
    }

    return (
        <div className="flex flex-col gap-3">
            <PlayerStrip players={players} turnPlayerId={turnPlayerId} />

            <section className="glass p-3.5" aria-label="Your moves">
                <div className="mb-2.5 flex items-center gap-2">
                    <span className="tiny">{isMyMove ? 'Your move' : 'Waiting'}</span>
                    <span className="flex-1" />
                    <span className="pill">{match.commandCount} moves</span>
                </div>
                {isMyMove ? (
                    <MoveButtons
                        match={match}
                        disabled={isSending}
                        onSend={send}
                        onCompose={(command) => setDraft(JSON.stringify(command, null, 2))}
                    />
                ) : (
                    <p className="text-sm text-tx-2">Nothing to do until another player moves.</p>
                )}
            </section>

            {match.events.length > 0 && <JsonBlock title={`Last move · ${match.events.length} events`} value={match.events} />}
            <JsonBlock title="Table view (raw)" value={match.view} defaultOpen />

            <p className="text-center text-xs text-tx-2">Placeholder table: the real one is on its way.</p>

            <CommandComposer draft={draft} onChange={setDraft} onClose={() => setDraft(null)} onSend={sendDraft} isSending={isSending} />
        </div>
    );
}

/**
 * The plugin Table contract: { match, room, players, me, sendCommand, readOnly, onPlayedThrough }.
 * Nothing is played back over time here, so every update counts as played at once.
 */
export function PlaceholderTable(props) {
    const { match, onPlayedThrough } = props;
    useEffect(() => {
        if (match) {
            onPlayedThrough?.(match.commandCount);
        }
    }, [match, onPlayedThrough]);

    return (
        <ZoneTransitionProvider>
            <TableBody {...props} />
        </ZoneTransitionProvider>
    );
}
