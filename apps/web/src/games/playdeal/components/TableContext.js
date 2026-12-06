// What every piece of the table reads: { ctx, input, hiddenIds, moves, isSending, dragHandleProps }.
//   ctx        the words context { view, cards, nameOf, viewerId } (model/words.js)
//   input      useTableInput's state and tap handlers
//   hiddenIds  card ids still flying in (drawn hidden until they land)
//   moves      this seat's legalMoves
//   isSending  whether a command is on its way
//   dragHandleProps(card)  props that let a card be dragged onto a glowing place, or undefined
//              when it can't be picked up now
import { createContext, useContext } from 'react';

export const TableContext = createContext(null);

export function useTable() {
    return useContext(TableContext);
}
