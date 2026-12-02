const router = require('express').Router()
const db = require('../config/db')
const { authMiddleware, adminOnly } = require('../middleware/auth')
const { findActiveLeagueForTeams } = require('../services/teamRosterRules')

// GET /api/players/leaders/:leagueId — top players by stat category
// IMPORTANT: This must come BEFORE /:playerId routes to match correctly
router.get('/leaders/:leagueId', async (req, res) => {
  const { category = 'points' } = req.query
  const statCol = ['points','rebounds','assists','steals','blocks'].includes(category) ? category : 'points'
  try {
    const [rows] = await db.query(`
      SELECT
        p.player_id, p.name, p.profile_picture,
        t.team_name,
        COUNT(DISTINCT ps.game_id) AS games_played,
        ROUND(AVG(ps.points), 1) AS avg_points,
        ROUND(AVG(ps.rebounds), 1) AS avg_rebounds,
        ROUND(AVG(ps.assists), 1) AS avg_assists,
        ROUND(AVG(ps.steals), 1) AS avg_steals,
        ROUND(AVG(ps.blocks), 1) AS avg_blocks,
        ROUND(AVG(ps.${statCol}), 1) AS stat_value,
        ROUND(AVG(ps.${statCol}), 1) AS ppg
      FROM player_stats ps
      JOIN players p ON ps.player_id = p.player_id
      JOIN teams t ON p.team_id = t.team_id
      JOIN games g ON ps.game_id = g.game_id AND g.league_id = t.league_id
      WHERE t.league_id = ?
        AND p.verification_status = 'verified'
        AND g.league_id = ?
      GROUP BY p.player_id, p.name, p.profile_picture, t.team_name
      ORDER BY stat_value DESC, p.name ASC
      LIMIT 10
    `, [req.params.leagueId, req.params.leagueId])
    res.json(rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to fetch leaders.' })
  }
})

// SEARCH /api/players/search — player lookup for forms and matching
router.get('/search', async (req, res) => {
  try {
    const q = (req.query.q || '').trim()
    if (!q) return res.json([])
    const search = `%${q}%`
    const [rows] = await db.query(`
      SELECT
        p.player_id, p.name, p.student_id, p.barangay,
        p.barangay_lat, p.barangay_lng, p.barangay_place_id,
        p.team_id, t.team_name, p.verification_status
      FROM players p
      LEFT JOIN teams t ON p.team_id = t.team_id
      WHERE p.student_id LIKE ? OR p.name LIKE ? OR p.barangay LIKE ?
      ORDER BY FIELD(p.verification_status, 'verified', 'pending', 'rejected'), p.name
      LIMIT 30
    `, [search, search, search])
    res.json(rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to search players.' })
  }
})

// GET /api/players/:playerId/stats — player stats
router.get('/:playerId/stats', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT
        COALESCE(SUM(played), 0) AS games_played,
        COALESCE(ROUND(AVG(points), 1), 0) AS ppg,
        COALESCE(ROUND(AVG(field_goals_made), 1), 0) AS fgm,
        COALESCE(ROUND(AVG(field_goals_attempted), 1), 0) AS fga,
        COALESCE(ROUND(100 * SUM(field_goals_made) / NULLIF(SUM(field_goals_attempted), 0), 1), 0) AS fg_pct,
        COALESCE(ROUND(AVG(three_pointers_made), 1), 0) AS three_pm,
        COALESCE(ROUND(AVG(three_pointers_attempted), 1), 0) AS three_pa,
        COALESCE(ROUND(100 * SUM(three_pointers_made) / NULLIF(SUM(three_pointers_attempted), 0), 1), 0) AS three_pct,
        COALESCE(ROUND(AVG(free_throws_made), 1), 0) AS ftm,
        COALESCE(ROUND(AVG(free_throws_attempted), 1), 0) AS fta,
        COALESCE(ROUND(100 * SUM(free_throws_made) / NULLIF(SUM(free_throws_attempted), 0), 1), 0) AS ft_pct,
        COALESCE(ROUND(AVG(offensive_rebounds), 1), 0) AS oreb,
        COALESCE(ROUND(AVG(defensive_rebounds), 1), 0) AS dreb,
        COALESCE(ROUND(AVG(rebounds), 1), 0) AS rpg,
        COALESCE(ROUND(AVG(assists), 1), 0) AS apg,
        COALESCE(ROUND(AVG(turnovers), 1), 0) AS topg,
        COALESCE(ROUND(AVG(steals), 1), 0) AS spg,
        COALESCE(ROUND(AVG(blocks), 1), 0) AS bpg,
        COALESCE(ROUND(AVG(fouls), 1), 0) AS fpg,
        COALESCE(SUM(double_double), 0) AS double_doubles,
        COALESCE(SUM(triple_double), 0) AS triple_doubles,
        COALESCE(SUM(points), 0) AS total_points,
        COALESCE(SUM(rebounds), 0) AS total_rebounds,
        COALESCE(SUM(assists), 0) AS total_assists,
        COALESCE(SUM(steals), 0) AS total_steals,
        COALESCE(SUM(blocks), 0) AS total_blocks,
        COALESCE(SUM(fouls), 0) AS total_fouls,
        COALESCE(SUM(turnovers), 0) AS total_turnovers
      FROM (
        SELECT
          ps.game_id,
          MAX(COALESCE(ps.played, 0)) AS played,
          SUM(COALESCE(ps.points, 0)) AS points,
          SUM(COALESCE(ps.field_goals_made, 0)) AS field_goals_made,
          SUM(COALESCE(ps.field_goals_attempted, 0)) AS field_goals_attempted,
          SUM(COALESCE(ps.three_pointers_made, 0)) AS three_pointers_made,
          SUM(COALESCE(ps.three_pointers_attempted, 0)) AS three_pointers_attempted,
          SUM(COALESCE(ps.free_throws_made, 0)) AS free_throws_made,
          SUM(COALESCE(ps.free_throws_attempted, 0)) AS free_throws_attempted,
          SUM(COALESCE(ps.offensive_rebounds, 0)) AS offensive_rebounds,
          SUM(COALESCE(ps.defensive_rebounds, 0)) AS defensive_rebounds,
          SUM(COALESCE(ps.rebounds, 0)) AS rebounds,
          SUM(COALESCE(ps.assists, 0)) AS assists,
          SUM(COALESCE(ps.turnovers, 0)) AS turnovers,
          SUM(COALESCE(ps.steals, 0)) AS steals,
          SUM(COALESCE(ps.blocks, 0)) AS blocks,
          SUM(COALESCE(ps.fouls, 0)) AS fouls,
          ((SUM(COALESCE(ps.points, 0)) >= 10) +
           (SUM(COALESCE(ps.rebounds, 0)) >= 10) +
           (SUM(COALESCE(ps.assists, 0)) >= 10) +
           (SUM(COALESCE(ps.steals, 0)) >= 10) +
           (SUM(COALESCE(ps.blocks, 0)) >= 10) >= 2) AS double_double,
          ((SUM(COALESCE(ps.points, 0)) >= 10) +
           (SUM(COALESCE(ps.rebounds, 0)) >= 10) +
           (SUM(COALESCE(ps.assists, 0)) >= 10) +
           (SUM(COALESCE(ps.steals, 0)) >= 10) +
           (SUM(COALESCE(ps.blocks, 0)) >= 10) >= 3) AS triple_double
        FROM player_stats ps
        JOIN games g ON g.game_id = ps.game_id
        LEFT JOIN game_cancellation_records cancellation ON cancellation.game_id = g.game_id
        WHERE ps.player_id = ?
          AND (g.status = 'completed' OR (g.status = 'canceled' AND cancellation.confirmed_at IS NOT NULL))
        GROUP BY ps.game_id
      ) game_stats
    `, [req.params.playerId])
    res.json(rows.length > 0 ? rows[0] : {})
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to fetch player stats.' })
  }
})

// GET /api/players — all players with full per-game averages
router.get('/', async (req, res) => {
  try {
    const { all } = req.query
    let query = `
      SELECT
        p.player_id, p.name, p.jersey_number, p.position, p.profile_picture,
        p.student_id, p.date_of_birth, p.height, p.weight, p.region, p.province, p.city, p.barangay,
        p.barangay_lat, p.barangay_lng, p.barangay_place_id,
        p.verification_status, p.verified_at, p.created_at,
        t.team_id, t.team_name, t.league_id,
        COALESCE(ROUND(AVG(ps.points), 1), 0) AS ppg,
        COALESCE(ROUND(AVG(ps.rebounds), 1), 0) AS rpg,
        COALESCE(ROUND(AVG(ps.assists), 1), 0) AS apg,
        COALESCE(ROUND(AVG(ps.steals), 1), 0) AS spg,
        COALESCE(ROUND(AVG(ps.blocks), 1), 0) AS bpg,
        COALESCE(ROUND(AVG(ps.fouls), 1), 0) AS fpg
      FROM players p
      LEFT JOIN teams t ON p.team_id = t.team_id
      LEFT JOIN player_stats ps ON ps.player_id = p.player_id
    `
    if (!all) {
      query += ` WHERE p.verification_status = 'verified'`
    }
    query += `
      GROUP BY p.player_id, p.name, p.jersey_number, p.position, p.profile_picture, p.student_id, p.date_of_birth, p.height, p.weight, p.region, p.province, p.city, p.barangay, p.barangay_lat, p.barangay_lng, p.barangay_place_id, p.verification_status, p.verified_at, p.created_at, t.team_id, t.team_name, t.league_id
      ORDER BY p.name
    `
    const [rows] = await db.query(query)
    res.json(rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to fetch players.' })
  }
})

// POST /api/players — add player (admin only)
router.post('/', authMiddleware, adminOnly, async (req, res) => {
  const { name, team_id, jersey_number, position } = req.body
  if (!name || !team_id) return res.status(400).json({ message: 'Name and team are required.' })
  try {
    const activeLeague = await findActiveLeagueForTeams(db, [team_id])
    if (activeLeague) {
      return res.status(409).json({ message: 'Players cannot be added to a team after its league becomes active.' })
    }

    const [result] = await db.query(
      'INSERT INTO players (name, team_id, jersey_number, position, verification_status) VALUES (?, ?, ?, ?, ?)',
      [name, team_id, jersey_number, position, 'verified']
    )
    res.status(201).json({ message: 'Player added.', player_id: result.insertId })
  } catch (err) {
    res.status(500).json({ message: 'Failed to add player.' })
  }
})

module.exports = router