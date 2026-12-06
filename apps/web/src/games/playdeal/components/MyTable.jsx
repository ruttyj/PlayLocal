// The viewer's own side of the table: their districts in a row (each a cascade), a "new
// district" slot when a card can start one, cards they were paid or took waiting to be placed,
// and their bank.
import { dropTargetProps, useZoneAnchor } from '@play/ui-kit';
import { areaKey, cardKey, zoneKey } from '../model/targeting.js';
import { bankTotal, completeCount, requestsToPlace } from '../model/table.js';
import { CollectionStack } from './CollectionStack.jsx';
import { PdCard } from './PdCard.jsx';
import { useTable } from './TableContext.js';

function NewDistrictSlot() {
    const { input } = useTable();
    const state = input.stateOf(areaKey('newCollection'));
    if (!state.targetable) {
        return null;
    }
    return (
        <button
            type="button"
            className="pd-newset"
            data-targetable=""
            {...dropTargetProps(areaKey('newCollection'))}
            onClick={() => input.tap(areaKey('newCollection'))}
        >
            <span aria-hidden="true">+</span>
            New district
        </button>
    );
}

function Bank({ player }) {
    const { ctx, input, hiddenIds } = useTable();
    const zoneId = `bank:${player.id}`;
    const anchorRef = useZoneAnchor(zoneId);
    const state = input.stateOf(zoneKey(zoneId));
    const total = bankTotal(ctx.view, player);
    const shown = player.bank.slice(-4);

    return (
        <button
            ref={anchorRef}
            type="button"
            className="pd-bank"
            data-zone-id={zoneId}
            data-targetable={state.targetable ? '' : undefined}
            {...dropTargetProps(zoneKey(zoneId))}
            aria-label={`Your bank, ${total}${state.targetable ? ': bank it here' : ''}`}
            onClick={() => input.tap(zoneKey(zoneId))}
        >
            <span className="pd-bank__label">Bank</span>
            <span className="pd-bank__total">
                <span className="pk-coin pd-coin-lg">{total}</span>
            </span>
            <span className="pd-bank__cards" aria-hidden="true">
                {shown.map((card) => (
                    <PdCard key={card.id} view={ctx.view} card={card} size="xs" style={{ visibility: hiddenIds.has(card.id) ? 'hidden' : 'visible' }} />
                ))}
            </span>
        </button>
    );
}

function PendingTray({ request, cards }) {
    const { ctx, input, dragHandleProps } = useTable();
    const anchorRef = useZoneAnchor(`pending:${request.id}`);
    // The tray pulses to say "these are yours to place" until the viewer picks one up; then the
    // places it can go take over the highlighting.
    const isPlacingOne = cards.some((card) => input.stateOf(cardKey(card.id)).selected);
    return (
        <div
            ref={anchorRef}
            className="pd-pending"
            data-zone-id={`pending:${request.id}`}
            data-waiting={isPlacingOne ? undefined : ''}
        >
            <span className="pd-pending__label">From {ctx.nameOf(request.targetId)} · tap to place</span>
            <div className="pd-pending__cards">
                {cards.map((card) => {
                    const state = input.stateOf(cardKey(card.id));
                    // Dragged like a hand card: picking it up selects it and its places glow.
                    return (
                        <div key={card.id} className="pd-pending__slot" {...dragHandleProps(card)}>
                            <PdCard
                                view={ctx.view}
                                card={card}
                                size="sm"
                                selected={state.selected}
                                className={state.isSource ? 'pd-glow-soft' : ''}
                                onTap={() => input.tap(cardKey(card.id), () => input.inspect(card))}
                            />
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

/** props: player (the viewer's view player) */
export function MyTable({ player }) {
    const { ctx } = useTable();
    const setsToWin = ctx.view.settings.setsToWin;
    const placing = requestsToPlace(ctx.view).filter(({ request }) => request.authorId === ctx.viewerId);

    return (
        <section className="pd-mine" aria-label="Your table">
            <div className="pd-mine__head">
                <span className="tiny">Your districts</span>
                <span className="pd-mine__goal" aria-label={`${completeCount(player)} of ${setsToWin} full sets`}>
                    {Array.from({ length: setsToWin }, (_, index) => (
                        <i key={index} data-on={index < completeCount(player) ? '' : undefined} />
                    ))}
                </span>
            </div>
            <div className="pd-mine__body">
                <div className="pd-row-scroll pd-mine__sets">
                    {player.collections.map((collection) => (
                        <CollectionStack key={collection.id} collection={collection} size="md" anchor />
                    ))}
                    {player.collections.length === 0 && <p className="pd-muted pd-mine__empty">Lay down properties to build districts</p>}
                    <NewDistrictSlot />
                </div>
                <Bank player={player} />
            </div>
            {placing.map(({ request, cards }) => (
                <PendingTray key={request.id} request={request} cards={cards} />
            ))}
        </section>
    );
}
