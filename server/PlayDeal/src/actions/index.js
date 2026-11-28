// Every command a player can send, in one list (A1). An action is { type, guards, apply }:
//   type    the Command it handles
//   guards  checks run in order before anything changes (rules/guards.js, B2)
//   apply   (state, command, events) changes the state and emits events (E1)
const ACTIONS = [
    require('./joinGame'),
    require('./startGame'),
    require('./drawCards'),
    require('./bankCard'),
    require('./playProperty'),
    require('./moveProperty'),
    require('./flipWild'),
    require('./playAction'),
    require('./addBuilding'),
    require('./sayNo'),
    require('./giveIn'),
    require('./pay'),
    require('./placeProperty'),
    require('./discard'),
    require('./endTurn'),
];

const actionsByType = new Map();
for (const action of ACTIONS) {
    actionsByType.set(action.type, action);
}

module.exports = { actionsByType };
