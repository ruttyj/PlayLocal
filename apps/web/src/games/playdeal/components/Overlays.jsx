// Banners and the big-moment overlay.
//   RequestBanner   open requests as one line each for everyone, with "Answer" for the viewer
//                   when their request sheet is closed
//   MomentOverlay   F1 option C for big moments (a win, a Hostile Takeover, a completed set) and
//                   a quick physical stamp for a Nope; it never takes taps
import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { transitions, useIsMotionReduced } from '@play/ui-kit';
import { openRequests, requestsToPlace } from '../model/table.js';
import { placingBannerLine, requestBannerLine } from '../model/words.js';
import { useTable } from './TableContext.js';

/** props: onAnswer() reopens the request sheet; isSheetOpen hides the viewer's Answer button */
export function RequestBanner({ onAnswer, isSheetOpen }) {
    const { ctx } = useTable();
    const requests = openRequests(ctx.view);
    // The viewer places their own cards from the tray on their table; others see who is placing.
    const placing = requestsToPlace(ctx.view).filter(({ request }) => request.authorId !== ctx.viewerId);
    if (requests.length === 0 && placing.length === 0) {
        return null;
    }

    return (
        <div className="pd-banner" role="status">
            {requests.map((request) => {
                const isMine = request.respondentId === ctx.viewerId;
                return (
                    <div key={request.id} className="pd-banner__row" data-mine={isMine ? '' : undefined}>
                        <span className="pd-banner__dot" aria-hidden="true" />
                        <span className="pd-banner__text">{requestBannerLine(ctx, request)}</span>
                        {isMine && !isSheetOpen && (
                            <button type="button" className="btn-primary btn-sm" onClick={onAnswer}>
                                Answer
                            </button>
                        )}
                    </div>
                );
            })}
            {placing.map(({ request, cards }) => (
                <div key={`placing:${request.id}`} className="pd-banner__row">
                    <span className="pd-banner__dot" aria-hidden="true" />
                    <span className="pd-banner__text">{placingBannerLine(ctx, request, cards)}</span>
                </div>
            ))}
        </div>
    );
}

// How long each kind of moment stays up, in ms.
const MOMENT_MS = { win: 2600, takeover: 2000, set: 1700, nope: 1000 };

function momentMotion(kind, reduced) {
    if (reduced) {
        return { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: transitions.fade };
    }
    if (kind === 'nope') {
        return {
            initial: { opacity: 0, scale: 2.2, rotate: -14 },
            animate: { opacity: 1, scale: 1, rotate: -8 },
            exit: { opacity: 0, scale: 0.9 },
            transition: transitions.physical,
        };
    }
    return {
        initial: { opacity: 0, scale: 0.6, y: 30 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 1.08 },
        transition: transitions.cinematic,
    };
}

/** props: moment ({ id, kind, title, detail, tone } or null), onDone() */
export function MomentOverlay({ moment, onDone }) {
    const reduced = useIsMotionReduced();

    useEffect(() => {
        if (!moment) {
            return undefined;
        }
        const timer = setTimeout(onDone, MOMENT_MS[moment.kind] ?? 1500);
        return () => clearTimeout(timer);
    }, [moment, onDone]);

    return (
        <AnimatePresence>
            {moment && (
                <motion.div
                    key={moment.id}
                    className="pd-moment"
                    data-kind={moment.kind}
                    aria-live="assertive"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={transitions.fade}
                >
                    <motion.div className="pd-moment__card" style={{ '--moment': moment.tone ?? 'var(--acc)' }} {...momentMotion(moment.kind, reduced)}>
                        <div className="pd-moment__title">{moment.title}</div>
                        {moment.detail && <div className="pd-moment__detail">{moment.detail}</div>}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
