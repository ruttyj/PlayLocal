// Banners and the big-moment overlay.
//   RequestBanner   open requests as one line each for everyone, with "Answer" for the viewer
//                   when their request sheet is closed
//   PlayDealMoment  F1 option C for big moments (a win, a Hostile Takeover, a completed set) and
//                   a quick physical stamp for a Nope; it never takes taps
import { FullScreenMoment } from '@play/ui-kit';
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

// The Nope's stamp red.
const NOPE_TONE = '#e0424f';

/**
 * A big moment (useTableStory) as ui-kit's FullScreenMoment: a framed panel for a win (with a
 * burst), a Hostile Takeover or a completed set, and a quick stamp for a Nope. Never takes taps.
 * props: moment ({ key, kind, title, detail, tone }) or null
 */
export function PlayDealMoment({ moment }) {
    let look = null;
    if (moment) {
        look = { key: moment.key, title: moment.title, detail: moment.detail, tone: moment.tone, look: 'panel', celebrate: moment.kind === 'win' };
        if (moment.kind === 'nope') {
            look = { ...look, look: 'stamp', tone: NOPE_TONE };
        }
    }
    return <FullScreenMoment moment={look} />;
}
