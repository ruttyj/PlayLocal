// The middle of the table: the deck (tap it to draw when that is the move), the play area
// (the latest play: its action card, any Rent Hikes and the Nopes answering it; also the target
// for cards aimed at nobody or everyone), the discard pile, and the last thing that happened
// (tap for the whole log).
import { CardRow, Pile, dropTargetProps, useZoneAnchor } from '@play/ui-kit';
import { cardLook } from '../model/cards.js';
import { areaKey } from '../model/targeting.js';
import { PdCard } from './PdCard.jsx';
import { useTable } from './TableContext.js';

function PlayArea() {
    const { ctx, input, hiddenIds } = useTable();
    const anchorRef = useZoneAnchor('active');
    const state = input.stateOf(areaKey('play'));
    const cards = ctx.view.active;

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
        <div
            ref={anchorRef}
            className="pd-play"
            data-zone-id="active"
            data-targetable={state.targetable ? '' : undefined}
            {...dropTargetProps(areaKey('play'))}
            {...props}
        >
            {cards.length === 0 && <span className="pd-play__label">{state.targetable ? 'Play here' : 'Play area'}</span>}
            {/* The play overlaps only when it outgrows the area (a long Nope chain). */}
            {cards.length > 0 && (
                <CardRow size="sm" gap={4} className="pd-play__cards">
                    {cards.map((card) => (
                        <PdCard
                            key={card.id}
                            view={ctx.view}
                            card={card}
                            size="sm"
                            style={{ visibility: hiddenIds.has(card.id) ? 'hidden' : 'visible' }}
                            onTap={() => input.inspect(card)}
                        />
                    ))}
                </CardRow>
            )}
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
