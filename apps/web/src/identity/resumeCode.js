// Continuing on another device. The match screen's QR code (ResumeSheet) is the room's link with a
// one-time code in it: /r/K7Q4?resume=<playerId>.<random>. The device that opens it takes the code
// off the address bar at once and keeps it in memory only, as with the host token, then trades it
// for that guest's identity cookie with POST /api/identity/resume before the room opens.
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys, redeemResumeCode } from '@/api/queries.js';
import { takeFromUrl } from './takeFromUrl.js';

const QUERY_PARAM = 'resume';

let pendingCode = null;

/** The link that opens a room as the guest who made `code`; `roomUrl` is the room's invite link. */
export function resumeUrl(roomUrl, code) {
    return `${roomUrl}?${QUERY_PARAM}=${code}`;
}

/** Moves ?resume= from the address bar into memory. Call once at startup, before the router reads the URL. */
export function captureResumeCodeFromUrl(location, history) {
    pendingCode = takeFromUrl(QUERY_PARAM, location, history);
}

function guestIdOf(code) {
    return code.split('.')[0];
}

/**
 * Makes this device the guest the link's code is for. `guest` is who it is now: an IdentityView,
 * null for nobody, undefined while that isn't known. Returns:
 *   isSettled       there was no code, or this device is that guest (already, or by now)
 *   isAsking        this device is another guest, whose cookie is the only way back to them:
 *                   nothing is sent until replaceGuest() is called
 *   error           why the code wasn't taken, or null
 */
export function useResumeExchange(guest) {
    const queryClient = useQueryClient();
    const [code] = useState(() => pendingCode);
    const [mayReplace, setMayReplace] = useState(false);
    useEffect(() => {
        // The code was for this visit: a room opened later must not bring it up again.
        pendingCode = null;
    }, []);

    const isSettled = code === null || guest?.playerId === guestIdOf(code);
    const isAsking = !isSettled && Boolean(guest) && !mayReplace;
    const { error } = useQuery({
        queryKey: ['resume', code],
        queryFn: async () => {
            await redeemResumeCode(code);
            await queryClient.invalidateQueries({ queryKey: queryKeys.identity });
            return true;
        },
        enabled: guest !== undefined && !isSettled && !isAsking,
        retry: false,
        staleTime: Infinity,
    });

    return { isSettled, isAsking, error, replaceGuest: () => setMayReplace(true) };
}
