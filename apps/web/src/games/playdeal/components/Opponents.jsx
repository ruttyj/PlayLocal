// The other players (C1 option A): a strip of compact cards (avatar with the turn ring, hand
// count, bank total and one pip block per district), and under it any opponent opened in full.
// An opponent opens when tapped, or by itself when one of their cards or sets is a target
// (C2: one-pick plays aim on the table).
import { Avatar, TurnTimerRing, useZoneAnchor } from '@play/ui-kit';
import { playerKey } from '../model/targeting.js';
import { bankTotal, completeCount, describeCollection } from '../model/table.js';
import { CollectionStack } from './CollectionStack.jsx';
import { PdCard } from './PdCard.jsx';
import { useTable } from './TableContext.js';

// --- Compact card ----------------------------------------------------------------

function Pip({ collection }) {
    const { ctx } = useTable();
    const anchorRef = useZoneAnchor(`collection:${collection.id}`);
    const info = describeCollection(ctx.view, collection);
    const cells = [];
    const cellCount = Math.max(info.size, 1);
    for (let index = 0; index < cellCount; index += 1) {
        cells.push(<i key={index} data-on={index < info.count ? '' : undefined} />);
    }
    return (
        <span
            ref={anchorRef}
            className="pd-pip"
            data-complete={info.isComplete ? '' : undefined}
            style={{ '--set': info.color }}
            title={`${info.name} ${info.count}/${info.size}`}
        >
            {cells}
        </span>
    );
}

function SeatAnchor({ playerId, children }) {
    const anchorRef = useZoneAnchor(`seat:${playerId}`);
    return (
        <span ref={anchorRef} className="pd-opp__avatar">
            {children}
        </span>
    );
}

function BankAnchor({ playerId, total }) {
    const anchorRef = useZoneAnchor(`bank:${playerId}`);
    return (
        <span ref={anchorRef} className="pd-opp__bank" aria-label={`bank ${total}`}>
            <span className="pk-coin">{total}</span>
        </span>
    );
}

function fullSetsText(count) {
    if (count === 1) {
        return '1 full set';
    }
    return `${count} full sets`;
}

function OpponentChip({ player, info, isTurn, isOpen, onToggle }) {
    const { ctx, input } = useTable();
    const state = input.stateOf(playerKey(player.id));
    const total = bankTotal(ctx.view, player);
    const avatar = <Avatar name={info.name} color={info.color} size="sm" offline={!info.online} />;

    return (
        <button
            type="button"
            className="pd-opp"
            data-turn={isTurn ? '' : undefined}
            data-open={isOpen ? '' : undefined}
            data-targetable={state.targetable ? '' : undefined}
            data-chosen={state.chosen ? '' : undefined}
            aria-label={`${info.name}: ${player.handCount} cards in hand, bank ${total}, ${fullSetsText(completeCount(player))}`}
            aria-expanded={isOpen}
            onClick={() => input.tap(playerKey(player.id), onToggle)}
        >
            <span className="pd-opp__top">
                <SeatAnchor playerId={player.id}>{isTurn ? <TurnTimerRing progress={1}>{avatar}</TurnTimerRing> : avatar}</SeatAnchor>
                <span className="pd-opp__who">
                    <span className="pd-opp__name">{info.name}</span>
                    <span className="pd-opp__meta">
                        <span className="pd-opp__hand" aria-hidden="true">{player.handCount}</span>
                        <BankAnchor playerId={player.id} total={total} />
                    </span>
                </span>
            </span>
            <span className="pd-opp__pips">
                {player.collections.map((collection) => (
                    <Pip key={collection.id} collection={collection} />
                ))}
                {player.collections.length === 0 && <span className="pd-opp__nosets">No districts</span>}
            </span>
        </button>
    );
}

// --- Opened tableau ---------------------------------------------------------------

function OpponentTableau({ player, info, onClose }) {
    const { ctx } = useTable();
    const total = bankTotal(ctx.view, player);
    return (
        <section className="pd-opp-open glass" aria-label={`${info.name}'s table`}>
            <header className="pd-opp-open__head">
                <Avatar name={info.name} color={info.color} size="sm" />
                <span className="pd-opp-open__name">{info.name}</span>
                <span className="pill">{player.handCount} in hand</span>
                <span className="pill">
                    <span className="pk-coin pd-coin-sm">{total}</span> bank
                </span>
                <span className="flex-1" />
                <button type="button" className="pd-close" aria-label={`Close ${info.name}'s table`} onClick={onClose}>
                    ×
                </button>
            </header>
            <div className="pd-row-scroll">
                {player.collections.map((collection) => (
                    <CollectionStack key={collection.id} collection={collection} size="sm" />
                ))}
                {player.collections.length === 0 && <p className="pd-muted">No districts yet</p>}
            </div>
            {player.bank.length > 0 && (
                <div className="pd-opp-open__bank">
                    {player.bank.map((card) => (
                        <PdCard key={card.id} view={ctx.view} card={card} size="xs" />
                    ))}
                </div>
            )}
        </section>
    );
}

// --- Strip ---------------------------------------------------------------------------

/**
 * props:
 *   opponents      view players in turn order after the viewer
 *   infoOf(id)     { name, color, online } from the shell's players
 *   turnPlayerId   whose turn it is
 *   openIds        Set of opponents shown in full
 *   onToggle(id)   open or close one
 */
export function Opponents({ opponents, infoOf, turnPlayerId, openIds, onToggle }) {
    // At most four opponents (five players), so the strip always shrinks to fit (C1).
    return (
        <div className="pd-opponents">
            <div className="pd-opp-strip">
                {opponents.map((player) => (
                    <OpponentChip
                        key={player.id}
                        player={player}
                        info={infoOf(player.id)}
                        isTurn={turnPlayerId === player.id}
                        isOpen={openIds.has(player.id)}
                        onToggle={() => onToggle(player.id)}
                    />
                ))}
            </div>
            {opponents
                .filter((player) => openIds.has(player.id))
                .map((player) => (
                    <OpponentTableau key={player.id} player={player} info={infoOf(player.id)} onClose={() => onToggle(player.id)} />
                ))}
        </div>
    );
}
