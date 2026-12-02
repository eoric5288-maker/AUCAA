const express = require('express')
const router = express.Router()
const db = require('../config/db')
const { authMiddleware, adminOnly } = require('../middleware/auth')
const { renderReportPdf } = require('../services/reportPdf')

const STAT_FIELDS = [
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
const GAME_STATUSES = ['upcoming', 'live', 'halftime', 'completed', 'forfeited', 'canceled']
const REPORTS = {
  'league-overview': 'League Overview',
  standings: 'Standings',
  'player-statistics': 'Player Statistics',
  'player-summary': 'Player Report',
  'player-box-score': 'Player Report: Box Score Detail',
  'team-report': 'Team Report',
  'schedule-results': 'Schedule and Results',
  'game-box-score': 'Game Box Score',
  'bracket-summary': 'Tournament Bracket',
}

const parsePositiveId = (value) => {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

function getDateRange(query) {
  const start = query.start_date || ''
  const end = query.end_date || ''
  const isDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }
  if ((start && !isDate(start)) || (end && !isDate(end)) || (start && end && start > end)) {
    return { error: 'Provide a valid date range using YYYY-MM-DD, with the start on or before the end.' }
  }
  return { start, end }
}

function dateClause(alias, range) {
  let sql = ''
  const values = []
  if (range.start) {
    sql += ` AND ${alias}.scheduled_time >= ?`
    values.push(`${range.start} 00:00:00`)
  }
  if (range.end) {
    sql += ` AND ${alias}.scheduled_time < DATE_ADD(?, INTERVAL 1 DAY)`
    values.push(`${range.end} 00:00:00`)
  }
  return { sql, values }
}

function getPeriod(range) {
  if (range.start && range.end) return `${range.start} to ${range.end}`
  if (range.start) return `From ${range.start}`
  if (range.end) return `Through ${range.end}`
  return 'Season to date'
}

function getScope(type, query) {
  if (type === 'player-statistics') {
    return query.team_id ? 'Verified players on selected team; completed games and confirmed cancellations' : 'Verified players; completed games and confirmed cancellations'
  }
  if (type === 'player-summary' || type === 'player-box-score') return 'Verified player; completed games and confirmed cancellations'
  if (type === 'team-report') return 'Selected team; verified roster; completed games and confirmed cancellations'
  if (type === 'schedule-results') return `Selected game statuses: ${query.status || 'all'}`
  if (type === 'game-box-score') return 'Selected game; recorded box score'
  if (type === 'bracket-summary') return 'Tournament-tagged games for this league'
  if (type === 'standings') return 'Completed games only'
  return 'All games in period; verified player and roster counts'
}

async function getLeague(leagueId) {
  const [rows] = await db.query(
    'SELECT league_id, name, season, status, format FROM leagues WHERE league_id = ?',
    [leagueId]
  )
  return rows[0] || null
}

async function getPlayerStats(leagueId, range, filters = {}) {
  const dates = dateClause('g', range)
  const filterValues = []
  let playerFilter = ''
  if (filters.teamId) {
    playerFilter += ' AND p.team_id = ?'
    filterValues.push(filters.teamId)
  }
  if (filters.playerId) {
    playerFilter += ' AND p.player_id = ?'
    filterValues.push(filters.playerId)
  }

  const [rows] = await db.query(`
    SELECT p.player_id, p.name, p.jersey_number, p.position, p.profile_picture,
      p.team_id, t.team_name, t.division,
      gs.game_id, gs.scheduled_time, gs.status AS game_status,
      gs.home_team_id, gs.away_team_id, gs.home_team_name, gs.away_team_name,
      gs.home_score, gs.away_score, COALESCE(gs.played, 0) AS played,
      ${STAT_FIELDS.map((field) => `COALESCE(gs.${field}, 0) AS ${field}`).join(',\n      ')}
    FROM players p
    JOIN teams t ON t.team_id = p.team_id
    LEFT JOIN (
      SELECT ps.player_id, g.game_id, g.scheduled_time, g.status,
        g.home_team_id, g.away_team_id, ht.team_name AS home_team_name,
        at.team_name AS away_team_name, g.home_score, g.away_score,
        MAX(COALESCE(ps.played, 0)) AS played,
        ${STAT_FIELDS.map((field) => `SUM(COALESCE(ps.${field}, 0)) AS ${field}`).join(',\n        ')}
      FROM player_stats ps
      JOIN games g ON g.game_id = ps.game_id
      JOIN teams ht ON ht.team_id = g.home_team_id
      JOIN teams at ON at.team_id = g.away_team_id
      LEFT JOIN game_cancellation_records cancellation ON cancellation.game_id = g.game_id
      WHERE g.league_id = ?
        AND (g.status = 'completed' OR (g.status = 'canceled' AND cancellation.confirmed_at IS NOT NULL))
        ${dates.sql}
      GROUP BY ps.player_id, g.game_id, g.scheduled_time, g.status,
        g.home_team_id, g.away_team_id, ht.team_name, at.team_name, g.home_score, g.away_score
    ) gs ON gs.player_id = p.player_id
    WHERE t.league_id = ? AND p.verification_status = 'verified' ${playerFilter}
    ORDER BY p.name, gs.scheduled_time
  `, [leagueId, ...dates.values, leagueId, ...filterValues])

  const playersById = new Map()
  rows.forEach((row) => {
    let player = playersById.get(Number(row.player_id))
    if (!player) {
      const totals = Object.fromEntries(STAT_FIELDS.map((field) => [field, 0]))
      player = {
        player_id: Number(row.player_id),
        name: row.name,
        jersey_number: row.jersey_number,
        position: row.position,
        profile_picture: row.profile_picture,
        team_id: Number(row.team_id),
        team_name: row.team_name,
        division: row.division,
        totals,
        appearances: 0,
        double_doubles: 0,
        triple_doubles: 0,
        games: [],
      }
      playersById.set(player.player_id, player)
    }

    if (row.game_id === null || row.game_id === undefined) return
    const game = {
      game_id: Number(row.game_id),
      scheduled_time: row.scheduled_time,
      status: row.game_status,
      home_team_id: Number(row.home_team_id),
      away_team_id: Number(row.away_team_id),
      home_team_name: row.home_team_name,
      away_team_name: row.away_team_name,
      home_score: Number(row.home_score) || 0,
      away_score: Number(row.away_score) || 0,
      played: Number(row.played) || 0,
    }
    STAT_FIELDS.forEach((field) => {
      game[field] = Number(row[field]) || 0
      player.totals[field] += game[field]
    })
    if (game.played) player.appearances += game.played

    if (game.played) {
      const tens = ['points', 'rebounds', 'assists', 'steals', 'blocks']
        .filter((field) => game[field] >= 10).length
      if (tens >= 2) player.double_doubles += 1
      if (tens >= 3) player.triple_doubles += 1
    }

    const isHome = player.team_id === game.home_team_id
    const opponentScore = isHome ? game.away_score : game.home_score
    const teamScore = isHome ? game.home_score : game.away_score
    game.opponent = isHome ? game.away_team_name : game.home_team_name
    game.result = game.status === 'canceled'
      ? `Canceled ${teamScore}-${opponentScore}`
      : `${teamScore > opponentScore ? 'W' : teamScore < opponentScore ? 'L' : '—'} ${teamScore}-${opponentScore}`
    player.games.push(game)
  })

  const averageFields = STAT_FIELDS.filter((field) => ![
    'field_goals_made', 'field_goals_attempted', 'three_pointers_made', 'three_pointers_attempted',
    'free_throws_made', 'free_throws_attempted',
  ].includes(field))
  const players = [...playersById.values()].map((player) => {
    const denominator = player.appearances
    player.games_played = denominator
    player.averages = Object.fromEntries(averageFields.map((field) => [
      field,
      denominator ? player.totals[field] / denominator : 0,
    ]))
    player.averages.field_goals_made = denominator ? player.totals.field_goals_made / denominator : 0
    player.averages.field_goals_attempted = denominator ? player.totals.field_goals_attempted / denominator : 0
    player.averages.three_pointers_made = denominator ? player.totals.three_pointers_made / denominator : 0
    player.averages.three_pointers_attempted = denominator ? player.totals.three_pointers_attempted / denominator : 0
    player.averages.free_throws_made = denominator ? player.totals.free_throws_made / denominator : 0
    player.averages.free_throws_attempted = denominator ? player.totals.free_throws_attempted / denominator : 0
    player.averages.fg_pct = player.totals.field_goals_attempted
      ? player.totals.field_goals_made * 100 / player.totals.field_goals_attempted : 0
    player.averages.three_pct = player.totals.three_pointers_attempted
      ? player.totals.three_pointers_made * 100 / player.totals.three_pointers_attempted : 0
    player.averages.ft_pct = player.totals.free_throws_attempted
      ? player.totals.free_throws_made * 100 / player.totals.free_throws_attempted : 0
    Object.assign(player, {
      ppg: player.averages.points,
      rpg: player.averages.rebounds,
      apg: player.averages.assists,
      topg: player.averages.turnovers,
      spg: player.averages.steals,
      bpg: player.averages.blocks,
      pfpg: player.averages.fouls,
      fg_pct: player.averages.fg_pct,
      three_pct: player.averages.three_pct,
      ft_pct: player.averages.ft_pct,
    })
    return player
  })
  return players
}

function countStatuses(games) {
  const counts = Object.fromEntries(GAME_STATUSES.map((status) => [status, 0]))
  games.forEach((game) => {
    if (Object.prototype.hasOwnProperty.call(counts, game.status)) counts[game.status] += 1
  })
  return counts
}

async function loadOverview(leagueId, range) {
  const dates = dateClause('g', range)
  const [[summary]] = await db.query(`
    SELECT COUNT(DISTINCT t.team_id) AS total_teams,
      COUNT(DISTINCT CASE WHEN p.verification_status = 'verified' THEN p.player_id END) AS total_players,
      COUNT(DISTINCT g.game_id) AS total_games,
      COUNT(DISTINCT CASE WHEN g.status = 'completed' THEN g.game_id END) AS completed,
      COUNT(DISTINCT CASE WHEN g.status = 'upcoming' THEN g.game_id END) AS upcoming,
      COUNT(DISTINCT CASE WHEN g.status = 'live' THEN g.game_id END) AS live,
      COUNT(DISTINCT CASE WHEN g.status = 'halftime' THEN g.game_id END) AS halftime,
      COUNT(DISTINCT CASE WHEN g.status = 'forfeited' THEN g.game_id END) AS forfeited,
      COUNT(DISTINCT CASE WHEN g.status = 'canceled' THEN g.game_id END) AS canceled
    FROM leagues l
    LEFT JOIN teams t ON t.league_id = l.league_id
    LEFT JOIN players p ON p.team_id = t.team_id
    LEFT JOIN games g ON g.league_id = l.league_id ${dates.sql}
    WHERE l.league_id = ?
  `, [...dates.values, leagueId])
  const [teams] = await db.query(`
    SELECT t.team_name, t.division, COUNT(p.player_id) AS roster_size
    FROM teams t
    LEFT JOIN players p ON p.team_id = t.team_id AND p.verification_status = 'verified'
    WHERE t.league_id = ?
    GROUP BY t.team_id, t.team_name, t.division
    ORDER BY t.team_name
  `, [leagueId])
  return {
    summary: {
      total_teams: Number(summary.total_teams) || 0,
      total_players: Number(summary.total_players) || 0,
      total_games: Number(summary.total_games) || 0,
      statusCounts: {
        completed: Number(summary.completed) || 0,
        upcoming: Number(summary.upcoming) || 0,
        live: Number(summary.live) || 0,
        halftime: Number(summary.halftime) || 0,
        forfeited: Number(summary.forfeited) || 0,
        canceled: Number(summary.canceled) || 0,
      },
    },
    teams,
  }
}

async function loadStandings(leagueId, range) {
  const dates = dateClause('g', range)
  const [rows] = await db.query(`
    SELECT t.team_id, t.team_name,
      SUM(CASE WHEN g.game_id IS NOT NULL AND (
        (g.home_team_id = t.team_id AND g.home_score > g.away_score) OR
        (g.away_team_id = t.team_id AND g.away_score > g.home_score)
      ) THEN 1 ELSE 0 END) AS wins,
      SUM(CASE WHEN g.game_id IS NOT NULL AND (
        (g.home_team_id = t.team_id AND g.home_score < g.away_score) OR
        (g.away_team_id = t.team_id AND g.away_score < g.home_score)
      ) THEN 1 ELSE 0 END) AS losses,
      COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.home_score
        WHEN g.away_team_id = t.team_id THEN g.away_score ELSE 0 END), 0) AS points_for,
      COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.away_score
        WHEN g.away_team_id = t.team_id THEN g.home_score ELSE 0 END), 0) AS points_against
    FROM teams t
    LEFT JOIN games g ON g.league_id = t.league_id AND g.status = 'completed'
      AND (g.home_team_id = t.team_id OR g.away_team_id = t.team_id) ${dates.sql}
    WHERE t.league_id = ?
    GROUP BY t.team_id, t.team_name
  `, [...dates.values, leagueId])
  const standings = rows.map((row) => {
    const wins = Number(row.wins) || 0
    const losses = Number(row.losses) || 0
    const pointsFor = Number(row.points_for) || 0
    const pointsAgainst = Number(row.points_against) || 0
    const gamesPlayed = wins + losses
    return {
      team_name: row.team_name,
      wins,
      losses,
      games_played: gamesPlayed,
      points_for: pointsFor,
      points_against: pointsAgainst,
      point_diff: pointsFor - pointsAgainst,
      win_pct: gamesPlayed ? wins / gamesPlayed : 0,
      avg_points: gamesPlayed ? pointsFor / gamesPlayed : 0,
    }
  }).sort((a, b) =>
    b.wins - a.wins ||
    b.point_diff - a.point_diff ||
    b.points_for - a.points_for ||
    a.points_against - b.points_against ||
    a.team_name.localeCompare(b.team_name)
  )
  const [[count]] = await db.query(`
    SELECT COUNT(*) AS count FROM games g
    WHERE g.league_id = ? AND g.status = 'completed' ${dates.sql}
  `, [leagueId, ...dates.values])
  return { standings, completedGames: Number(count.count) || 0 }
}

async function loadSchedule(leagueId, range, status) {
  const dates = dateClause('g', range)
  const validStatus = status && status !== 'all' ? status : null
  if (validStatus && !GAME_STATUSES.includes(validStatus)) {
    return { error: `Unsupported game status. Use: ${GAME_STATUSES.join(', ')} or all.` }
  }
  const statusSql = validStatus ? ' AND g.status = ?' : ''
  const statusValues = validStatus ? [validStatus] : []
  const [games] = await db.query(`
    SELECT g.game_id, g.scheduled_time, g.home_score, g.away_score, g.status, g.venue,
      g.bracket_round, g.bracket_stage, g.winner_team_id,
      ht.team_name AS home_team, at.team_name AS away_team, winner.team_name AS winner_team
    FROM games g
    JOIN teams ht ON ht.team_id = g.home_team_id
    JOIN teams at ON at.team_id = g.away_team_id
    LEFT JOIN teams winner ON winner.team_id = g.winner_team_id
    WHERE g.league_id = ? ${statusSql} ${dates.sql}
    ORDER BY g.scheduled_time, g.game_id
  `, [leagueId, ...statusValues, ...dates.values])
  return { games, statusCounts: countStatuses(games), totalGames: games.length }
}

async function loadTeamReport(leagueId, teamId, range) {
  const [[team]] = await db.query(
    'SELECT team_id, team_name, division FROM teams WHERE team_id = ? AND league_id = ?',
    [teamId, leagueId]
  )
  if (!team) return { error: 'Team not found in the selected league.' }
  const dates = dateClause('g', range)
  const [[record]] = await db.query(`
    SELECT COUNT(*) AS games_played,
      SUM(CASE WHEN (g.home_team_id = ? AND g.home_score > g.away_score)
        OR (g.away_team_id = ? AND g.away_score > g.home_score) THEN 1 ELSE 0 END) AS wins,
      SUM(CASE WHEN (g.home_team_id = ? AND g.home_score < g.away_score)
        OR (g.away_team_id = ? AND g.away_score < g.home_score) THEN 1 ELSE 0 END) AS losses,
      SUM(CASE WHEN g.home_team_id = ? THEN g.home_score ELSE g.away_score END) AS points_for,
      SUM(CASE WHEN g.home_team_id = ? THEN g.away_score ELSE g.home_score END) AS points_against
    FROM games g
    WHERE g.league_id = ? AND g.status = 'completed'
      AND (g.home_team_id = ? OR g.away_team_id = ?) ${dates.sql}
  `, [teamId, teamId, teamId, teamId, teamId, teamId, leagueId, teamId, teamId, ...dates.values])
  const stats = await getPlayerStats(leagueId, range, { teamId })
  const wins = Number(record.wins) || 0
  const losses = Number(record.losses) || 0
  const pointsFor = Number(record.points_for) || 0
  const pointsAgainst = Number(record.points_against) || 0
  return {
    team,
    players: stats,
    record: {
      games_played: wins + losses,
      wins,
      losses,
      points_for: pointsFor,
      points_against: pointsAgainst,
      point_diff: pointsFor - pointsAgainst,
    },
  }
}

async function loadGameBoxScore(leagueId, gameId) {
  const [[game]] = await db.query(`
    SELECT g.*, ht.team_name AS home_team, at.team_name AS away_team
    FROM games g
    JOIN teams ht ON ht.team_id = g.home_team_id
    JOIN teams at ON at.team_id = g.away_team_id
    WHERE g.game_id = ? AND g.league_id = ?
  `, [gameId, leagueId])
  if (!game) return { error: 'Game not found in the selected league.' }

  const statsTable = game.status === 'canceled' ? 'canceled_game_player_stats' : 'player_stats'
  const [players] = await db.query(`
    SELECT p.player_id, p.name, p.jersey_number, p.position, p.team_id, t.team_name,
      COALESCE(MAX(ps.played), 0) AS played,
      ${STAT_FIELDS.map((field) => `COALESCE(SUM(ps.${field}), 0) AS ${field}`).join(',\n      ')}
    FROM ${statsTable} ps
    JOIN players p ON p.player_id = ps.player_id
    JOIN teams t ON t.team_id = p.team_id
    WHERE ps.game_id = ? AND p.verification_status = 'verified'
    GROUP BY p.player_id, p.name, p.jersey_number, p.position, p.team_id, t.team_name
    ORDER BY t.team_name, p.jersey_number, p.name
  `, [gameId])
  players.forEach((player) => {
    player.fg_pct = Number(player.field_goals_attempted)
      ? Number(player.field_goals_made) * 100 / Number(player.field_goals_attempted) : 0
    player.three_pct = Number(player.three_pointers_attempted)
      ? Number(player.three_pointers_made) * 100 / Number(player.three_pointers_attempted) : 0
    player.ft_pct = Number(player.free_throws_attempted)
      ? Number(player.free_throws_made) * 100 / Number(player.free_throws_attempted) : 0
  })
  return { game, players }
}

async function loadBracket(leagueId) {
  const [games] = await db.query(`
    SELECT g.game_id, g.bracket_round, g.bracket_slot, g.bracket_stage, g.status,
      g.home_score, g.away_score, ht.team_name AS home_team, at.team_name AS away_team,
      winner.team_name AS winner_team
    FROM games g
    LEFT JOIN teams ht ON ht.team_id = g.home_team_id
    LEFT JOIN teams at ON at.team_id = g.away_team_id
    LEFT JOIN teams winner ON winner.team_id = g.winner_team_id
    WHERE g.league_id = ?
      AND (g.bracket_id IS NOT NULL OR g.bracket_round IS NOT NULL OR g.bracket_stage IS NOT NULL)
    ORDER BY g.bracket_round, g.bracket_slot, g.scheduled_time, g.game_id
  `, [leagueId])
  return { games }
}

router.get('/options/:leagueId', authMiddleware, adminOnly, async (req, res) => {
  const leagueId = parsePositiveId(req.params.leagueId)
  if (!leagueId) return res.status(400).json({ message: 'Invalid league ID.' })
  try {
    const league = await getLeague(leagueId)
    if (!league) return res.status(404).json({ message: 'League not found.' })
    const [teams, players, games] = await Promise.all([
      db.query(
        'SELECT team_id, team_name, division FROM teams WHERE league_id = ? ORDER BY team_name',
        [leagueId]
      ),
      db.query(`
        SELECT p.player_id, p.name, p.jersey_number, p.position, p.team_id, t.team_name
        FROM players p
        JOIN teams t ON t.team_id = p.team_id
        WHERE t.league_id = ? AND p.verification_status = 'verified'
        ORDER BY t.team_name, p.jersey_number, p.name
      `, [leagueId]),
      db.query(`
        SELECT g.game_id, g.scheduled_time, g.status, ht.team_name AS home_team, at.team_name AS away_team
        FROM games g
        JOIN teams ht ON ht.team_id = g.home_team_id
        JOIN teams at ON at.team_id = g.away_team_id
        WHERE g.league_id = ?
        ORDER BY g.scheduled_time DESC, g.game_id DESC
      `, [leagueId]),
    ])
    res.json({
      league,
      teams: teams[0],
      players: players[0],
      games: games[0],
    })
  } catch (error) {
    console.error('[Report PDFs] failed to load report options', error)
    res.status(500).json({ message: 'Failed to load report options.' })
  }
})

router.get('/:type/:leagueId', authMiddleware, adminOnly, async (req, res) => {
  const { type } = req.params
  const leagueId = parsePositiveId(req.params.leagueId)
  if (!REPORTS[type]) return res.status(400).json({ message: 'Unsupported report type.' })
  if (!leagueId) return res.status(400).json({ message: 'Invalid league ID.' })
  const range = getDateRange(req.query)
  if (range.error) return res.status(400).json({ message: range.error })

  try {
    const league = await getLeague(leagueId)
    if (!league) return res.status(404).json({ message: 'League not found.' })
    let data

    if (type === 'league-overview') {
      data = await loadOverview(leagueId, range)
    } else if (type === 'standings') {
      data = await loadStandings(leagueId, range)
    } else if (type === 'player-statistics') {
      const teamId = req.query.team_id ? parsePositiveId(req.query.team_id) : null
      if (req.query.team_id && !teamId) return res.status(400).json({ message: 'Invalid team ID.' })
      if (teamId) {
        const [[team]] = await db.query('SELECT team_id FROM teams WHERE team_id = ? AND league_id = ?', [teamId, leagueId])
        if (!team) return res.status(404).json({ message: 'Team not found in the selected league.' })
      }
      const players = await getPlayerStats(leagueId, range, { teamId })
      data = { players }
    } else if (type === 'player-summary' || type === 'player-box-score') {
      const playerId = parsePositiveId(req.query.player_id)
      const teamId = parsePositiveId(req.query.team_id)
      if (!playerId) return res.status(400).json({ message: 'Select a player for this report.' })
      if (!teamId) return res.status(400).json({ message: "Select the player's team for this report." })
      const players = await getPlayerStats(leagueId, range, { playerId, teamId })
      const player = players[0]
      if (!player) return res.status(404).json({ message: 'Verified player not found in the selected league.' })
      data = { player, games: player.games }
    } else if (type === 'team-report') {
      const teamId = parsePositiveId(req.query.team_id)
      if (!teamId) return res.status(400).json({ message: 'Select a team for this report.' })
      data = await loadTeamReport(leagueId, teamId, range)
      if (data.error) return res.status(404).json({ message: data.error })
    } else if (type === 'schedule-results') {
      data = await loadSchedule(leagueId, range, req.query.status || 'all')
      if (data.error) return res.status(400).json({ message: data.error })
    } else if (type === 'game-box-score') {
      const gameId = parsePositiveId(req.query.game_id)
      if (!gameId) return res.status(400).json({ message: 'Select a game for this report.' })
      data = await loadGameBoxScore(leagueId, gameId)
      if (data.error) return res.status(404).json({ message: data.error })
    } else {
      data = await loadBracket(leagueId)
    }

    const title = REPORTS[type]
    const generatedAt = new Date().toLocaleString('en-US', { timeZoneName: 'short' })
    const pdf = await renderReportPdf({
      type,
      title,
      league,
      period: getPeriod(range),
      scope: getScope(type, req.query),
      generatedAt,
      data,
    })
    const safeTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="aucaa-${safeTitle}-${leagueId}.pdf"`)
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('Pragma', 'no-cache')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.send(pdf)
  } catch (error) {
    console.error(`[Report PDFs] ${type} report failed`, error)
    res.status(500).json({ message: 'Failed to generate the report PDF.' })
  }
})

module.exports = router
