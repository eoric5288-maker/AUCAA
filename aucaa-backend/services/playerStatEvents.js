const { MAX_PERSONAL_FOULS } = require('./gameLineups')

const shotEvents = {
  two_point_missed: {
    field_goals_attempted: 1,
  },
  two_point_made: {
    field_goals_made: 1,
    field_goals_attempted: 1,
    points: 2,
  },
  three_point_missed: {
    field_goals_attempted: 1,
    three_pointers_attempted: 1,
  },
  three_point_made: {
    field_goals_made: 1,
    field_goals_attempted: 1,
    three_pointers_made: 1,
    three_pointers_attempted: 1,
    points: 3,
  },
  free_throw_missed: {
    free_throws_attempted: 1,
  },
  free_throw_made: {
    free_throws_made: 1,
    free_throws_attempted: 1,
    points: 1,
  },
}

const incrementableStats = new Set([
  'offensive_rebounds',
  'defensive_rebounds',
  'assists',
  'turnovers',
  'steals',
  'blocks',
  'fouls',
])
function getPlayerStatEventDelta({ action, stat }) {
  if (action === 'player_appeared') return { played: 1 }
  if (action === 'player_appearance_undo') return { played: -1 }
  if (Object.prototype.hasOwnProperty.call(shotEvents, action)) {
    return { ...shotEvents[action] }
  }
  if (typeof action === 'string' && action.startsWith('undo_')) {
    const event = action.slice('undo_'.length)
    if (Object.prototype.hasOwnProperty.call(shotEvents, event)) {
      return Object.fromEntries(
        Object.entries(shotEvents[event]).map(([field, amount]) => [field, -amount])
      )
    }
  }
  if (action === 'stat_increment' && incrementableStats.has(stat)) {
    return { [stat]: 1 }
  }
  if (action === 'stat_decrement' && incrementableStats.has(stat)) {
    return { [stat]: -1 }
  }
  return null
}

function canApplyPlayerStatEvent({ action, stat, stats, baseline }) {
  const delta = getPlayerStatEventDelta({ action, stat })
  if (!delta) return false

  const isValidForStats = (current, minimums = {}) => {
    const next = { ...current }
    for (const [field, amount] of Object.entries(delta)) {
      next[field] = Number(next[field] || 0) + amount
      if (next[field] < Number(minimums[field] || 0)) return false
    }
    if (Number(next.fouls || 0) > MAX_PERSONAL_FOULS) return false

    const reboundDelta = delta.offensive_rebounds || delta.defensive_rebounds || 0
    const nextRebounds = Number(current.rebounds || 0) + reboundDelta
    if (nextRebounds < Number(minimums.rebounds || 0)) return false

    if (action === 'player_appearance_undo') {
      const statFields = [
        'points',
        'field_goals_made',
        'field_goals_attempted',
        'three_pointers_made',
        'three_pointers_attempted',
        'free_throws_made',
        'free_throws_attempted',
        'offensive_rebounds',
        'defensive_rebounds',
        'rebounds',
        'assists',
        'turnovers',
        'steals',
        'blocks',
        'fouls',
      ]
      return Number(current.played || 0) > 0 && statFields.every((field) => Number(current[field] || 0) === 0)
    }

    return (
      Number(next.field_goals_attempted || 0) >= Number(next.field_goals_made || 0) &&
      Number(next.three_pointers_attempted || 0) >= Number(next.three_pointers_made || 0) &&
      Number(next.field_goals_made || 0) >= Number(next.three_pointers_made || 0) &&
      Number(next.field_goals_attempted || 0) - Number(next.three_pointers_attempted || 0) >=
        Number(next.field_goals_made || 0) - Number(next.three_pointers_made || 0) &&
      Number(next.free_throws_attempted || 0) >= Number(next.free_throws_made || 0)
    )
  }

  const current = stats || {}
  if (!isValidForStats(current, baseline)) return false
  if (baseline) {
    const quarterStats = Object.fromEntries(
      [...new Set([...Object.keys(current), ...Object.keys(baseline), ...Object.keys(delta), 'rebounds'])]
        .map((field) => [field, Number(current[field] || 0) - Number(baseline[field] || 0)])
    )
    if (!isValidForStats(quarterStats)) return false
  }
  return true
}

module.exports = { canApplyPlayerStatEvent, getPlayerStatEventDelta }
