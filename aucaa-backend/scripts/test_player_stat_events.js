const assert = require('node:assert/strict')
const { canApplyPlayerStatEvent, getPlayerStatEventDelta } = require('../services/playerStatEvents')

function sumEvents(events) {
  return events.reduce((totals, event) => {
    const delta = getPlayerStatEventDelta(event)
    assert.ok(delta, `Expected a valid event: ${JSON.stringify(event)}`)
    for (const [stat, amount] of Object.entries(delta)) {
      totals[stat] = (totals[stat] || 0) + amount
    }
    return totals
  }, {})
}

const scoring = sumEvents([
  { action: 'three_point_made' },
  { action: 'two_point_made' },
  { action: 'two_point_made' },
])
assert.equal(scoring.points, 7)
assert.equal(scoring.field_goals_made, 3)
assert.equal(scoring.field_goals_attempted, 3)
assert.equal(scoring.three_pointers_made, 1)
assert.equal(scoring.three_pointers_attempted, 1)

const attempts = sumEvents([
  { action: 'two_point_missed' },
  { action: 'three_point_missed' },
  { action: 'free_throw_missed' },
  { action: 'free_throw_made' },
])
assert.equal(attempts.points, 1)
assert.equal(attempts.field_goals_attempted, 2)
assert.equal(attempts.three_pointers_attempted, 1)
assert.equal(attempts.free_throws_attempted, 2)
assert.equal(attempts.free_throws_made, 1)

assert.deepEqual(getPlayerStatEventDelta({ action: 'stat_increment', stat: 'points' }), null)
assert.deepEqual(getPlayerStatEventDelta({ action: 'stat_increment', stat: 'assists' }), { assists: 1 })
assert.deepEqual(getPlayerStatEventDelta({ action: 'stat_decrement', stat: 'assists' }), { assists: -1 })
assert.deepEqual(getPlayerStatEventDelta({ action: 'player_appeared' }), { played: 1 })
assert.deepEqual(getPlayerStatEventDelta({ action: 'player_appearance_undo' }), { played: -1 })

assert.deepEqual(getPlayerStatEventDelta({ action: 'undo_two_point_made' }), {
  field_goals_made: -1,
  field_goals_attempted: -1,
  points: -2,
})
assert.deepEqual(getPlayerStatEventDelta({ action: 'undo_three_point_missed' }), {
  field_goals_attempted: -1,
  three_pointers_attempted: -1,
})
assert.deepEqual(getPlayerStatEventDelta({ action: 'undo_free_throw_made' }), {
  free_throws_made: -1,
  free_throws_attempted: -1,
  points: -1,
})

const oneMadeTwo = {
  points: 2,
  field_goals_made: 1,
  field_goals_attempted: 1,
  three_pointers_made: 0,
  three_pointers_attempted: 0,
  free_throws_made: 0,
  free_throws_attempted: 0,
}
assert.equal(canApplyPlayerStatEvent({ action: 'undo_two_point_made', stats: oneMadeTwo }), true)
assert.equal(canApplyPlayerStatEvent({ action: 'undo_two_point_missed', stats: oneMadeTwo }), false)
assert.equal(canApplyPlayerStatEvent({
  action: 'undo_two_point_missed',
  stats: { ...oneMadeTwo, field_goals_attempted: 2 },
}), true)
assert.equal(canApplyPlayerStatEvent({
  action: 'undo_three_point_missed',
  stats: { ...oneMadeTwo, field_goals_attempted: 2, field_goals_made: 1, three_pointers_attempted: 1 },
}), true)
assert.equal(canApplyPlayerStatEvent({ action: 'stat_decrement', stat: 'assists', stats: { assists: 0 } }), false)
assert.equal(canApplyPlayerStatEvent({
  action: 'undo_two_point_missed',
  stats: { field_goals_attempted: 3, field_goals_made: 2 },
  baseline: { field_goals_attempted: 3, field_goals_made: 2 },
}), false)
assert.equal(canApplyPlayerStatEvent({
  action: 'undo_two_point_missed',
  stats: { field_goals_attempted: 4, field_goals_made: 2 },
  baseline: { field_goals_attempted: 3, field_goals_made: 2 },
}), true)
assert.equal(canApplyPlayerStatEvent({
  action: 'undo_two_point_missed',
  stats: { field_goals_attempted: 4, field_goals_made: 1 },
  baseline: { field_goals_attempted: 2, field_goals_made: 0 },
}), true)
assert.equal(canApplyPlayerStatEvent({
  action: 'undo_two_point_missed',
  stats: { field_goals_attempted: 3, field_goals_made: 1 },
  baseline: { field_goals_attempted: 2, field_goals_made: 0 },
}), false)
assert.equal(canApplyPlayerStatEvent({
  action: 'stat_decrement',
  stat: 'assists',
  stats: { assists: 5 },
  baseline: { assists: 4 },
}), true)
assert.equal(canApplyPlayerStatEvent({
  action: 'stat_decrement',
  stat: 'assists',
  stats: { assists: 4 },
  baseline: { assists: 4 },
}), false)
assert.equal(canApplyPlayerStatEvent({
  action: 'stat_decrement',
  stat: 'offensive_rebounds',
  stats: { offensive_rebounds: 2, rebounds: 2 },
  baseline: { offensive_rebounds: 1, rebounds: 1 },
}), true)
assert.equal(canApplyPlayerStatEvent({
  action: 'stat_decrement',
  stat: 'offensive_rebounds',
  stats: { offensive_rebounds: 1, rebounds: 1 },
  baseline: { offensive_rebounds: 1, rebounds: 1 },
}), false)
assert.equal(canApplyPlayerStatEvent({ action: 'stat_increment', stat: 'fouls', stats: { fouls: 5 } }), true)
assert.equal(canApplyPlayerStatEvent({ action: 'stat_increment', stat: 'fouls', stats: { fouls: 6 } }), false)
assert.equal(canApplyPlayerStatEvent({ action: 'stat_decrement', stat: 'fouls', stats: { fouls: 6 } }), true)
assert.equal(canApplyPlayerStatEvent({ action: 'stat_decrement', stat: 'offensive_rebounds', stats: { offensive_rebounds: 1, rebounds: 1 } }), true)
assert.equal(canApplyPlayerStatEvent({ action: 'stat_decrement', stat: 'defensive_rebounds', stats: { defensive_rebounds: 1, rebounds: 0 } }), false)
assert.equal(canApplyPlayerStatEvent({
  action: 'player_appearance_undo',
  stats: { played: 1 },
}), true)
assert.equal(canApplyPlayerStatEvent({
  action: 'player_appearance_undo',
  stats: { played: 1, assists: 1 },
}), false)

console.log('Player-stat event tests passed.')
