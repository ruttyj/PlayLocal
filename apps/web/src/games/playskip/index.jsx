// PlaySkip's plugin: the table (PlaySkipTable.jsx), the rules sheet, the lobby thumbnail and the
// host's deck editor (DeckEditor.jsx).
import { RulesPages } from '../placeholder/RulesPages.jsx';
import { ThumbnailScene } from '../placeholder/ThumbnailScene.jsx';
import { DeckEditor } from './DeckEditor.jsx';
import { numberFace, stepFace, wildFace } from './faces.js';
import { PlaySkipTable } from './PlaySkipTable.jsx';

const RULE_PAGES = [
    { heading: 'Goal', body: 'Be the first to play every card from your stock pile.' },
    {
        heading: 'Building',
        body: 'Four shared piles count up from 1 to 12. Play the next number on any pile; a full pile is cleared.',
        cards: [numberFace(1), numberFace(2), numberFace(3)],
    },
    { heading: 'Your turn', body: 'Your hand fills to 5. Play from your hand, the top of your stock or your discard piles. Discard one to end.' },
    { heading: 'Wilds', body: 'A wild counts as whatever number the pile needs.', cards: [wildFace(), wildFace(7)] },
    {
        heading: '+2 and −1',
        body: 'Only when the host adds them. They go on any pile and move its number, round past 12: a +2 on 11 makes 1, a −1 on an empty pile makes 11.',
        cards: [stepFace(2), stepFace(-1)],
    },
];

export const id = 'playskip';
export const Table = PlaySkipTable;
export const OptionsEditor = DeckEditor;

export function RulesSheet({ open, onOpenChange }) {
    return <RulesPages open={open} onOpenChange={onOpenChange} title="PlaySkip rules" pages={RULE_PAGES} />;
}

export function Thumbnail({ size = 'md' }) {
    return <ThumbnailScene cards={[numberFace(1), numberFace(2), numberFace(3)]} size={size} />;
}
