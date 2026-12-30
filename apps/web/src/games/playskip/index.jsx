// PlaySkip's plugin: the table (PlaySkipTable.jsx), the rules sheet, the lobby thumbnail and the
// host's decks (DeckGallery.jsx).
import { OPERATIONS } from '@play/game-playskip/special-cards';
import { RulesPages } from '../placeholder/RulesPages.jsx';
import { ThumbnailScene } from '../placeholder/ThumbnailScene.jsx';
import { DeckGallery } from './DeckGallery.jsx';
import { faceOf, numberFace, specialFace } from './faces.js';
import { PlaySkipTable } from './PlaySkipTable.jsx';

const PLUS_1 = { operation: 'PLUS', amount: 1 };

const RULE_PAGES = [
    { heading: 'Goal', body: 'Be the first to play every card from your stock pile.' },
    {
        heading: 'Building',
        body: 'Four shared piles count up from 1 to 12. Play the next number on any pile; a full pile is cleared.',
        cards: [numberFace(1), numberFace(2), numberFace(3)],
    },
    { heading: 'Your turn', body: 'Your hand fills up: to 5 cards, unless the host chose another number. Play from your hand, the top of your stock or your discard piles. Discard one to end.' },
    {
        heading: 'Undo',
        body: 'In your turn you can ask to take back your last play, then the one before it, if every other player approves. A play from your stock or one that filled your hand brought out new cards, so it stays, and so do the plays before it. You can ask for your discard back too, until the next player makes a move.',
    },
    { heading: '+1', body: 'A +1 goes on any build pile and counts as the next number.', cards: [specialFace(PLUS_1), specialFace(PLUS_1, 7)] },
    {
        heading: 'Special cards',
        body: 'These optional cards change a build pile’s number. A +2 on 11 makes 1. A −2 on an empty pile makes 10. ×, ÷ and ×÷ need a nonempty pile. For ±, choose the left half for minus or the right half for plus. For ×÷, choose the left half for ÷ or the right half for ×.',
        cards: Object.keys(OPERATIONS).map((operation) => specialFace({ operation, amount: 2 })),
    },
    {
        heading: 'Swap',
        body: 'When the deck includes Swap, play it on the Action pile. Pick cards in your hand, up to as many as the draw pile holds, then tap Confirm on the Action pile, or Keep hand to swap none. Draw one for each, then shuffle the old cards and the Swap back into the deck. Keep playing. You can’t undo a Swap or earlier plays.',
        cards: [faceOf({ key: 'SWAP' })],
    },
];

export const id = 'playskip';
export const Table = PlaySkipTable;
export const OptionsEditor = DeckGallery;

export function RulesSheet({ open, onOpenChange }) {
    return <RulesPages open={open} onOpenChange={onOpenChange} title="PlaySkip rules" pages={RULE_PAGES} />;
}

export function Thumbnail({ size = 'md' }) {
    return <ThumbnailScene cards={[numberFace(1), numberFace(2), numberFace(3)]} size={size} />;
}
