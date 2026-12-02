const assert = require('node:assert/strict')
const { canSubstitutePlayer, normalizeStartingLineup } = require('../services/gameLineups')

const starters = {
  home: [1, 2, 3, 4, 5],
  away: [6, 7, 8, 9, 10],
}

assert.deepEqual(normalizeStartingLineup(starters), starters)
assert.equal(normalizeStartingLineup({ ...starters, home: [1, 2, 3, 4] }), null)
assert.equal(normalizeStartingLineup({ ...starters, away: [6, 7, 8, 9, 9] }), null)
assert.equal(normalizeStartingLineup({ ...starters, away: [1, 7, 8, 9, 10] }), null)
assert.equal(canSubstitutePlayer({
  activeCount: 6,
  outgoingActive: true,
  incomingActive: false,
  incomingFouls: 0,
}), false)
assert.equal(canSubstitutePlayer({
  activeCount: 5,
  outgoingActive: true,
  incomingActive: false,
  incomingFouls: 0,
}), true)
assert.equal(canSubstitutePlayer({
  activeCount: 5,
  outgoingActive: false,
  incomingActive: false,
  incomingFouls: 0,
}), false)
assert.equal(canSubstitutePlayer({
  activeCount: 4,
  outgoingActive: false,
  incomingActive: false,
  incomingFouls: 0,
}), true)
assert.equal(canSubstitutePlayer({
  activeCount: 4,
  outgoingActive: true,
  incomingActive: false,
  incomingFouls: 0,
}), false)
assert.equal(canSubstitutePlayer({
  activeCount: 4,
  outgoingActive: false,
  incomingActive: false,
  incomingFouls: 6,
}), false)

console.log('Game-lineup tests passed.')
