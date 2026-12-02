const MIN_TEAM_ROSTER_SIZE = 5

async function findActiveLeagueForTeams(executor, teamIds) {
  const ids = [...new Set((teamIds || []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
  if (!ids.length) return null

  const placeholders = ids.map(() => '?').join(', ')
  const [[league]] = await executor.query(`
    SELECT l.league_id, l.name
    FROM teams t
    JOIN leagues l ON l.league_id = t.league_id
    WHERE t.team_id IN (${placeholders}) AND l.status = 'active'
    LIMIT 1
  `, ids)
  return league || null
}

async function findActiveLeagueForPlayer(executor, playerId) {
  const [[league]] = await executor.query(`
    SELECT l.league_id, l.name
    FROM players p
    JOIN teams t ON t.team_id = p.team_id
    JOIN leagues l ON l.league_id = t.league_id
    WHERE p.player_id = ? AND l.status = 'active'
    LIMIT 1
  `, [playerId])
  return league || null
}

async function getTeamsBelowMinimum(executor, leagueId, teamIds) {
  const params = [leagueId]
  let teamFilter = ''
  if (teamIds?.length) {
    teamFilter = ` AND t.team_id IN (${teamIds.map(() => '?').join(', ')})`
    params.push(...teamIds)
  }

  const [rows] = await executor.query(`
    SELECT t.team_id, t.team_name,
      COUNT(CASE WHEN p.verification_status = 'verified' THEN p.player_id END) AS verified_player_count
    FROM teams t
    LEFT JOIN players p ON p.team_id = t.team_id
    WHERE t.league_id = ?${teamFilter}
    GROUP BY t.team_id, t.team_name
    HAVING verified_player_count < ?
    ORDER BY t.team_name
  `, [...params, MIN_TEAM_ROSTER_SIZE])
  return rows
}

function formatRosterMinimumError(teams) {
  const details = teams.map((team) =>
    `${team.team_name} (${Number(team.verified_player_count)}/${MIN_TEAM_ROSTER_SIZE} verified players)`
  )
  return `Each participating team needs at least ${MIN_TEAM_ROSTER_SIZE} verified players. ${details.join('; ')}.`
}

module.exports = {
  MIN_TEAM_ROSTER_SIZE,
  findActiveLeagueForTeams,
  findActiveLeagueForPlayer,
  getTeamsBelowMinimum,
  formatRosterMinimumError,
}
