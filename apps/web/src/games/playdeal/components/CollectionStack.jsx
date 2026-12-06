// One district on the table: its cards cascaded top to bottom so each band shows, with a
// header of progress (2/3) and rent. The whole district glows when it is a target (charge rent
// on it, build on it, take it); single cards glow when they are (steal, swap, move).
import { cardWidths, dropTargetProps, useZoneAnchor } from '@play/ui-kit';
import { cardKey, zoneKey } from '../model/targeting.js';
import { describeCollection } from '../model/table.js';
import { PdCard } from './PdCard.jsx';
import { useTable } from './TableContext.js';

// The share of a card's height each card under the top one shows: enough for its band.
const CASCADE_SHOWN = 0.31;

function cascadeMetrics(size, count) {
    const width = cardWidths[size];
    const height = Math.round(width * 1.4);
    const offset = Math.round(height * CASCADE_SHOWN);
    return { width, height, offset, total: height + Math.max(count - 1, 0) * offset };
}

function CollectionHeader({ info }) {
    let progress = `${info.count}/${info.size}`;
    if (info.size === 0) {
        progress = 'Wild';
    }
    return (
        <div className="pd-stack__head">
            <span className="pd-stack__progress" style={{ '--set': info.color }}>
                {info.isComplete ? '✓ Full' : progress}
            </span>
            {info.rent > 0 && <span className="pd-stack__rent" aria-label={`rent ${info.rent}`}>{info.rent}</span>}
        </div>
    );
}

/**
 * props:
 *   collection   a view collection { id, set, isComplete, cards }
 *   size         card size ('sm', 'md')
 *   anchor       register 'collection:<id>' as a flight anchor (only one element per zone may)
 */
export function CollectionStack({ collection, size, anchor = false }) {
    const { ctx, input, hiddenIds } = useTable();
    const zoneId = `collection:${collection.id}`;
    const anchorRef = useZoneAnchor(anchor ? zoneId : undefined);
    const info = describeCollection(ctx.view, collection);
    const zoneState = input.stateOf(zoneKey(zoneId));
    const metrics = cascadeMetrics(size, collection.cards.length);

    function handleCardTap(event, card) {
        event.stopPropagation();
        const cardState = input.stateOf(cardKey(card.id));
        if (zoneState.targetable && !cardState.targetable) {
            input.tap(zoneKey(zoneId));
            return;
        }
        input.tap(cardKey(card.id), () => input.inspect(card));
    }

    const wrapperProps = {};
    if (zoneState.targetable) {
        wrapperProps.role = 'button';
        wrapperProps.tabIndex = 0;
        wrapperProps['aria-label'] = `${info.name} district`;
        wrapperProps.onClick = () => input.tap(zoneKey(zoneId));
        wrapperProps.onKeyDown = (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                input.tap(zoneKey(zoneId));
            }
        };
    }

    return (
        <div
            ref={anchorRef}
            className="pd-stack"
            data-zone-id={zoneId}
            data-complete={info.isComplete ? '' : undefined}
            data-targetable={zoneState.targetable ? '' : undefined}
            data-chosen={zoneState.chosen ? '' : undefined}
            {...dropTargetProps(zoneKey(zoneId))}
            style={{ '--set': info.color }}
            {...wrapperProps}
        >
            <CollectionHeader info={info} />
            <div className="pd-stack__cards" style={{ width: metrics.width, height: metrics.total }}>
                {collection.cards.map((card, index) => {
                    const state = input.stateOf(cardKey(card.id));
                    return (
                        <PdCard
                            key={card.id}
                            view={ctx.view}
                            card={card}
                            collectionSet={collection.set}
                            size={size}
                            selected={state.selected}
                            chosen={state.chosen}
                            targetable={state.targetable}
                            className="pd-stack__card"
                            {...dropTargetProps(cardKey(card.id))}
                            style={{ top: index * metrics.offset, visibility: hiddenIds.has(card.id) ? 'hidden' : 'visible' }}
                            onTap={(event) => handleCardTap(event, card)}
                        />
                    );
                })}
            </div>
        </div>
    );
}
