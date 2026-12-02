// What every piece of the table reads: { ctx, input, hiddenIds, moves, send }.
//   ctx        the words context { view, cards, nameOf, viewerId } (model/words.js)
//   input      useTableInput's state and tap handlers
//   hiddenIds  card ids still flying in (drawn hidden until they land)
//   moves      this seat's legalMoves
import { createContext, useContext } from 'react';

export const TableContext = createContext(null);

export function useTable() {
    return useContext(TableContext);
}
