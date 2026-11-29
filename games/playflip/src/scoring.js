import { isNumberCard, isModifierCard } from './cards.js';

// How a set of cards in front of a player scores, in this order:
//   1. add up the number cards
//   2. a x2 card doubles that sum (only the numbers, never the bonuses)
//   3. add every +N bonus card
//   4. add the Lucky Seven bonus when the player collected seven different numbers
// Action cards score nothing. A busted player scores 0 whatever they hold (the caller decides).
//
// cards: Card objects. hasLuckySeven: whether this player made the Lucky Seven.
// luckySevenBonus: the option's value.
const scoreCards = (cards, { hasLuckySeven, luckySevenBonus }) => {
    let numberSum = 0;
    let multiplier = 1;
    let bonusSum = 0;

    for (const card of cards) {
        if (isNumberCard(card)) {
            numberSum += card.definition.number;
        } else if (isModifierCard(card) && card.definition.multiplier) {
            multiplier *= card.definition.multiplier;
        } else if (isModifierCard(card)) {
            bonusSum += card.definition.bonus;
        }
    }

    let score = numberSum * multiplier + bonusSum;
    if (hasLuckySeven) {
        score += luckySevenBonus;
    }
    return score;
};

export { scoreCards };
