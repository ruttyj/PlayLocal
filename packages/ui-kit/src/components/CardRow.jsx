// A row of cards that overlaps only when it runs out of room: each slot shrinks evenly (CSS
// flex-shrink, no measuring) and the last card keeps its full width, so the newest is always
// whole. For a line of cards in front of a player, a play area, a bank.
import { Children } from 'react';
import { cardWidths } from '../tokens.js';

/**
 * props:
 *   size        the cards' size ('sm'): sets the slot width
 *   gap?        px between cards while they fit (5)
 *   emptyText?  shown when there are no children
 *   className?
 *   children    the cards (keyed); each is put in its own slot
 */
export function CardRow({ size = 'sm', gap = 5, emptyText = '', className = '', children }) {
    const cards = Children.toArray(children);
    const style = { '--cw': `${cardWidths[size]}px`, '--gap': `${gap}px` };

    return (
        <div className={`pk-card-row ${className}`.trim()} style={style}>
            {cards.length === 0 && emptyText && <span className="pk-card-row__empty">{emptyText}</span>}
            {cards.map((card) => (
                <div key={card.key} className="pk-card-row__slot">
                    {card}
                </div>
            ))}
        </div>
    );
}
