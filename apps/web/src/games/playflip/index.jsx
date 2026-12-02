// PlayFlip's plugin: the live table, the rules sheet and the lobby thumbnail.
import { RulesPages } from '../placeholder/RulesPages.jsx';
import { ThumbnailScene } from '../placeholder/ThumbnailScene.jsx';
import { actionFace, faceForDefinition, numberFace } from './faces.jsx';
import { PlayFlipTable } from './PlayFlipTable.jsx';

const DOUBLE = faceForDefinition({ kind: 'modifier', multiplier: 2 });
const PLUS_FOUR = faceForDefinition({ kind: 'modifier', bonus: 4 });

const RULE_PAGES = [
    {
        heading: 'Goal',
        body: 'Play rounds until someone reaches the target score. Highest total then wins.',
    },
    {
        heading: 'Hit or stay',
        body: 'On your turn, Hit to take a card or Stay to bank your points and sit the round out. A number you already have busts you: 0 points this round.',
        cards: [numberFace(4), numberFace(9), numberFace(4)],
    },
    {
        heading: 'The deck',
        body: 'Numbers 0 to 12, with as many copies of each number as its value (one 0). Big numbers score more but come up more often.',
        cards: [numberFace(0), numberFace(7), numberFace(12)],
    },
    {
        heading: 'Modifiers',
        body: '+2 to +10 add to your round. ×2 doubles your numbers (not your bonuses). They never bust you.',
        cards: [PLUS_FOUR, DOUBLE],
    },
    {
        heading: 'Lucky Seven',
        body: 'Seven different numbers ends the round at once, and you score a bonus on top.',
    },
    {
        heading: 'Lock In',
        body: 'Pick a player still in, yourself included: they bank what they have and stop for the round.',
        cards: [actionFace('lockIn')],
    },
    {
        heading: 'Triple Draw',
        body: 'Pick a player still in, yourself included: they must take the next three cards, one at a time.',
        cards: [actionFace('tripleDraw')],
    },
    {
        heading: 'Lifeline',
        body: 'Keep it: your next repeat is thrown away instead of busting you. You can hold one; a second goes to a player without one.',
        cards: [actionFace('lifeline')],
    },
];

export const id = 'playflip';
export const Table = PlayFlipTable;

export function RulesSheet({ open, onOpenChange }) {
    return <RulesPages open={open} onOpenChange={onOpenChange} title="PlayFlip rules" pages={RULE_PAGES} />;
}

export function Thumbnail({ size = 'md' }) {
    return <ThumbnailScene cards={[numberFace(7), actionFace('lifeline'), DOUBLE]} size={size} />;
}
