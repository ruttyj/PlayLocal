// PlaySkip's plugin: the table (PlaySkipTable.jsx), the rules sheet, the lobby thumbnail and the
// host's decks (DeckGallery.jsx).
import { OPERATIONS } from '@play/game-playskip/special-cards';
import { RulesPages } from '../placeholder/RulesPages.jsx';
import { ThumbnailScene } from '../placeholder/ThumbnailScene.jsx';
import { DeckGallery } from './DeckGallery.jsx';
import { numberFace, specialFace } from './faces.js';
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
        body: 'In your turn you can ask to take back your last play, then the one before it, if every other player approves. A play from your stock or one that filled your hand brought out new cards, so it stays, and so do the plays before it.',
    },
    { heading: '+1', body: 'A +1 goes on any pile and counts as the next number.', cards: [specialFace(PLUS_1), specialFace(PLUS_1, 7)] },
    {
        heading: 'Special cards',
        body: 'Only when the host adds them. They go on any pile and change its number, round past 12: a +2 on 11 makes 1, a −2 on an empty pile makes 10. Only × and ÷ can’t go on an empty pile. A ± is yours to choose: put it on the left half of a pile for minus, on the right half for plus.',
        cards: Object.keys(OPERATIONS).map((operation) => specialFace({ operation, amount: 2 })),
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
