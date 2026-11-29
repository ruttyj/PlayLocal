// The card work still to do this round, kept as a stack in state.round.tasks (last = next).
// A stack because work started while resolving a card finishes before the work that was
// waiting: a Triple Draw dealt to the second player completes before the deal reaches the
// third.
//
//   draw           { kind, playerId, remaining, heldActionIds }
//                  the player takes `remaining` cards one at a time. A hit is a draw of 1, the
//                  deal is a draw of 1 per player, and a Triple Draw is a draw of 3. Lock In and
//                  Triple Draw cards taken during it are held in heldActionIds and resolved once
//                  the draw is over, if the player is still in the round.
//   resolveAction  { kind, playerId, cardId }
//                  the player picks who a held Lock In or Triple Draw card affects.

const TaskKind = Object.freeze({
    DRAW: 'draw',
    RESOLVE_ACTION: 'resolveAction',
});

const drawTask = (playerId, count) => {
    return { kind: TaskKind.DRAW, playerId, remaining: count, heldActionIds: [] };
};

const resolveActionTask = (playerId, cardId) => {
    return { kind: TaskKind.RESOLVE_ACTION, playerId, cardId };
};

const pushTask = (state, task) => {
    state.round.tasks.push(task);
};

const topTask = (state) => {
    const tasks = state.round.tasks;
    return tasks[tasks.length - 1];
};

const popTask = (state) => {
    return state.round.tasks.pop();
};

export { TaskKind, drawTask, resolveActionTask, pushTask, topTask, popTask };
