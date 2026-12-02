// One PlayDeal card: ui-kit's Card (A3 ivory frame) with the card's look from the view, plus
// PlayDeal's own touches (split and rainbow bands) through the class and style Card passes on.
import { forwardRef } from 'react';
import { Card } from '@play/ui-kit';
import { cardLook } from '../model/cards.js';

/**
 * props: view, card (a view card, or null for face down), collectionSet (the set of the district
 * it is drawn in, if any), size, selected, chosen, targetable, disabled, onTap, className, style,
 * plus anything Card takes.
 */
export const PdCard = forwardRef(function PdCard({ view, card, collectionSet, className = '', style, ...rest }, ref) {
    const look = cardLook(view, card, { collectionSet });
    const classes = [look.className, className].filter(Boolean).join(' ');
    return <Card ref={ref} face={look.face} className={classes} style={{ ...look.style, ...style }} {...rest} />;
});
