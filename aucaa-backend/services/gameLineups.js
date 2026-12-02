const MAX_ACTIVE_PLAYERS = 5
const MAX_PERSONAL_FOULS = 6

function normalizeStartingLineup(lineup) {
  if (!lineup || typeof lineup !== 'object') return null

  const home = normalizePlayerIds(lineup.home)
  const away = normalizePlayerIds(lineup.away)
  if (!home || !away) return null
  if (new Set([...home, ...away]).size !== MAX_ACTIVE_PLAYERS * 2) return null

  return { home, away }
}

function normalizePlayerIds(playerIds) {
  if (!Array.isArray(playerIds) || playerIds.length !== MAX_ACTIVE_PLAYERS) return null
  const ids = playerIds.map(Number)
  if (!ids.every((id) => Number.isSafeInteger(id) && id > 0)) return null
  return new Set(ids).size === MAX_ACTIVE_PLAYERS ? ids : null
}

function canSubstitutePlayer({ activeCount, outgoingActive, incomingActive, incomingFouls }) {
  if (!Number.isInteger(activeCount) || activeCount < 0 || activeCount > MAX_ACTIVE_PLAYERS) return false
  if (incomingActive || Number(incomingFouls) >= MAX_PERSONAL_FOULS) return false
  return activeCount === MAX_ACTIVE_PLAYERS ? Boolean(outgoingActive) : !outgoingActive
}

module.exports = {
  MAX_ACTIVE_PLAYERS,
  MAX_PERSONAL_FOULS,
  canSubstitutePlayer,
  normalizeStartingLineup,
}
