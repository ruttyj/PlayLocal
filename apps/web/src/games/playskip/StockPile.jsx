// A player's stock pile, the one everyone races to empty: a gold frame no other pile has, a stack
// as thick as the cards left in it, and the count. The frame heats up over the last three cards.
import { useZoneAnchor } from '@play/ui-kit';
import { stackDepths, stockHeat } from './stockPile.js';
import { StreakBadge } from './StreakBadge.jsx';

const EMBERS_PER_HEAT = 4;

/** The edges of the cards under the top one. */
function StackEdges({ count }) {
    return stackDepths(count).map((depth) => (
        <span key={depth} className="pc-stack__edge" style={{ '--depth': depth, zIndex: -Math.ceil(depth * 100) }} aria-hidden="true" />
    ));
}

/** Sparks rising off a stock that is nearly gone: more of them the fewer cards are left. */
function Embers({ heat }) {
    const embers = [];
    for (let index = 0; index < heat * EMBERS_PER_HEAT; index += 1) {
        embers.push(
            <i
                key={index}
                style={{
                    left: `${(index * 37) % 100}%`,
                    animationDelay: `${(index * 0.29) % 1.7}s`,
                    '--drift': `${((index % 5) - 2) * 5}px`,
                }}
            />,
        );
    }
    return (
        <span className="pc-embers" aria-hidden="true">
            {embers}
        </span>
    );
}

/**
 * props: stock (tableModel.readStock), seat, run (hooks.js useStreak), label? (above the pile),
 * isMine, children: the top card, or an empty slot
 */
export function StockPile({ stock, seat, run, label, isMine = false, children }) {
    const anchorRef = useZoneAnchor(stock.zoneId);
    const heat = stockHeat(stock.count);
    const description = isMine ? `${stock.count} left in your stock` : `Stock, ${stock.count} left`;

    return (
        <div className="pc-stock" data-mine={isMine ? '' : undefined} data-heat={heat || undefined} role="group" aria-label={description}>
            {label && <span className="pc-stock__label">{label}</span>}
            <div ref={anchorRef} className="pc-stack" data-zone-id={stock.zoneId}>
                <StackEdges count={stock.count} />
                {children}
                {heat > 0 && <Embers heat={heat} />}
                {stock.count > 0 && (
                    <span className="pc-count" aria-hidden="true">
                        {stock.count}
                    </span>
                )}
                <StreakBadge run={run} seat={seat} />
            </div>
        </div>
    );
}
