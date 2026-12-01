// The middle of the table: the deck (tap it to draw when that is the move), the play area
// (where action cards land, and the target for cards aimed at nobody or everyone), the discard
// pile, and the last thing that happened (tap for the whole log).
import { Pile, useZoneAnchor } from '@play/ui-kit';
import { cardLook } from '../model/cards.js';
import { areaKey } from '../model/targeting.js';
import { PdCard } from './PdCard.jsx';
import { useTable } from './TableContext.js';

const MAX_SHOWN_IN_PLAY = 4;

function PlayArea() {
    const { ctx, input, hiddenIds } = useTable();
    const anchorRef = useZoneAnchor('active');
    const state = input.stateOf(areaKey('play'));
    // The newest few; the rest are counted, so a busy turn doesn't overflow the area.
    const cards = ctx.view.active.slice(-MAX_SHOWN_IN_PLAY);
    const hiddenCount = ctx.view.active.length - cards.length;

    const props = {};
    if (state.targetable) {
        props.role = 'button';
        props.tabIndex = 0;
        props['aria-label'] = 'Play it here';
        props.onClick = () => input.tap(areaKey('play'));
        props.onKeyDown = (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                input.tap(areaKey('play'));
            }
        };
    }

    return (
        <div ref={anchorRef} className="pd-play" data-zone-id="active" data-targetable={state.targetable ? '' : undefined} {...props}>
            {cards.length === 0 && <span className="pd-play__label">{state.targetable ? 'Play here' : 'Play area'}</span>}
            <div className="pd-play__cards">
                {hiddenCount > 0 && <span className="pill pd-play__more">+{hiddenCount}</span>}
                {cards.map((card, index) => (
                    <PdCard
                        key={card.id}
                        view={ctx.view}
                        card={card}
                        size="sm"
                        style={{ marginLeft: index === 0 ? 0 : -26, visibility: hiddenIds.has(card.id) ? 'hidden' : 'visible' }}
                        onTap={() => input.inspect(card)}
                    />
                ))}
            </div>
        </div>
    );
}

/**
 * props:
 *   drawMove     the drawCards move when drawing is the move now, else null
 *   onDraw()     sends it
 *   lastLine     the newest log line
 *   onOpenLog()
 */
export function Centre({ drawMove, onDraw, lastLine, onOpenLog }) {
    const { ctx, input } = useTable();
    const discard = ctx.view.discard;
    const topDiscard = discard[discard.length - 1];
    let discardFace;
    if (topDiscard) {
        discardFace = cardLook(ctx.view, topDiscard).face;
    }

    return (
        <section className="pd-centre" aria-label="Table centre">
            <div className="pd-centre__row">
                <div className="pd-deck" data-ready={drawMove ? '' : undefined}>
                    <Pile
                        zoneId="deck"
                        top={null}
                        count={ctx.view.deckCount}
                        size="sm"
                        showCount
                        label={drawMove ? 'Draw' : 'Deck'}
                        targetable={Boolean(drawMove)}
                        onTap={drawMove ? onDraw : undefined}
                    />
                </div>
                <PlayArea />
                <Pile
                    zoneId="discard"
                    top={discardFace}
                    count={discard.length}
                    size="sm"
                    label="Discard"
                    onTap={topDiscard ? () => input.inspect(topDiscard) : undefined}
                />
            </div>
            <button type="button" className="pd-lastline" onClick={onOpenLog} aria-label="Open the table log">
                <span className="pd-lastline__dot" aria-hidden="true" />
                <span className="truncate">{lastLine ?? 'The deal begins'}</span>
            </button>
        </section>
    );
}
