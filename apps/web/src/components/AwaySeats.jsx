// The way back into a match for someone it locked out: the browser they have now isn't signed in as
// the player they were (the server's address changed, or it's another phone). They pick their name
// among the players who are away and carry on in that seat.
import { useState } from 'react';
import { toast } from 'sonner';
import { LIMITS } from '@play/protocol';
import { Avatar, seatColor } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { useTakeSeat } from '@/api/queries.js';
import { ConfirmSheet } from './ConfirmSheet.jsx';

function SeatButton({ seat, displayName, onClick }) {
    return (
        <button
            type="button"
            className="glass flex w-full items-center gap-3 px-3.5 py-3 text-left transition-transform active:scale-[0.99]"
            onClick={onClick}
        >
            <Avatar name={displayName} color={seatColor(seat)} />
            <b className="min-w-0 flex-1 truncate">I&apos;m {displayName}</b>
            <span className="text-xs text-tx-2">Seat {seat}</span>
        </button>
    );
}

/**
 * props:
 *   code            the room's code
 *   seats           [{ seat, displayName }], the seats whose players are away
 *   onSeated(room)  the caller has the seat
 *   onRefused()     the server said no, so `seats` is out of date
 */
export function AwaySeats({ code, seats, onSeated, onRefused }) {
    const [chosen, setChosen] = useState(null);
    const takeSeat = useTakeSeat();
    const name = chosen?.displayName ?? '';

    async function take() {
        try {
            onSeated(await takeSeat.mutateAsync({ code, seat: chosen.seat }));
        } catch (error) {
            toast.error(errorMessage(error));
            setChosen(null);
            onRefused();
        }
    }

    let hint = 'Pick your name to get your seat back.';
    if (seats.length === 0) {
        hint = `Your seat shows up here once nobody has been on it for ${LIMITS.SEAT_FREE_AFTER_MS / 1000} seconds.`;
    }
    return (
        <section className="mt-4 flex w-full max-w-[320px] flex-col gap-2" aria-labelledby="away-seats-title">
            <h2 id="away-seats-title" className="font-bold">
                Were you playing?
            </h2>
            <p className="text-sm text-tx-1">{hint}</p>
            {seats.map((entry) => (
                <SeatButton key={entry.seat} seat={entry.seat} displayName={entry.displayName} onClick={() => setChosen(entry)} />
            ))}
            <ConfirmSheet
                open={chosen !== null}
                onOpenChange={(open) => !open && setChosen(null)}
                title={`Take ${name}'s seat?`}
                description={`Only do this if you were playing as ${name}. You'll carry on with those cards.`}
                confirmLabel="Take the seat"
                isBusy={takeSeat.isPending}
                onConfirm={take}
            />
        </section>
    );
}
