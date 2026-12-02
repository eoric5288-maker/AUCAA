const router = require('express').Router()
const db = require('../config/db')
const { authMiddleware, adminOnly } = require('../middleware/auth')

// GET /api/teams/leaders/:leagueId — team leaders across core season stats
router.get('/leaders/:leagueId', async (req, res) => {
  const leagueId = Number(req.params.leagueId)
  if (!Number.isSafeInteger(leagueId) || leagueId < 1) {
    return res.status(400).json({ message: 'Invalid league ID.' })
  }

  try {
    const [rows] = await db.query(`
      SELECT
        t.team_id, t.team_name, t.division,
        game_stats.games_played,
        game_stats.ppg,
        COALESCE(ROUND(player_totals.rebounds / NULLIF(game_stats.games_played, 0), 1), 0) AS rpg,
        COALESCE(ROUND(player_totals.assists / NULLIF(game_stats.games_played, 0), 1), 0) AS apg,
        COALESCE(ROUND(player_totals.blocks / NULLIF(game_stats.games_played, 0), 1), 0) AS bpg,
        COALESCE(ROUND(player_totals.steals / NULLIF(game_stats.games_played, 0), 1), 0) AS spg,
        COALESCE(ROUND(
          100 * player_totals.fgm / NULLIF(player_totals.fga, 0), 1
        ), 0) AS fg_pct,
        COALESCE(player_totals.three_pm, 0) AS three_pm,
        COALESCE(ROUND(
          100 * player_totals.three_pm / NULLIF(player_totals.three_pa, 0), 1
        ), 0) AS three_pct,
        COALESCE(ROUND(
          100 * player_totals.ftm / NULLIF(player_totals.fta, 0), 1
        ), 0) AS ft_pct
      FROM teams t
      JOIN (
        SELECT team_games.team_id, COUNT(*) AS games_played,
          COALESCE(ROUND(AVG(team_games.points), 1), 0) AS ppg
        FROM (
          SELECT g.home_team_id AS team_id, COALESCE(g.home_score, 0) AS points
          FROM games g
          WHERE g.league_id = ?
            AND (
              g.status = 'completed'
              OR (g.status = 'canceled' AND EXISTS (
                SELECT 1 FROM game_cancellation_records cancellation
                WHERE cancellation.game_id = g.game_id AND cancellation.confirmed_at IS NOT NULL
              ))
            )
          UNION ALL
          SELECT g.away_team_id AS team_id, COALESCE(g.away_score, 0) AS points
          FROM games g
          WHERE g.league_id = ?
            AND (
              g.status = 'completed'
              OR (g.status = 'canceled' AND EXISTS (
                SELECT 1 FROM game_cancellation_records cancellation
                WHERE cancellation.game_id = g.game_id AND cancellation.confirmed_at IS NOT NULL
              ))
            )
        ) team_games
        GROUP BY team_games.team_id
      ) game_stats ON game_stats.team_id = t.team_id
      LEFT JOIN (
        SELECT p.team_id,
          SUM(COALESCE(ps.rebounds, 0)) AS rebounds,
          SUM(COALESCE(ps.assists, 0)) AS assists,
          SUM(COALESCE(ps.blocks, 0)) AS blocks,
          SUM(COALESCE(ps.steals, 0)) AS steals,
          SUM(COALESCE(ps.field_goals_made, 0)) AS fgm,
          SUM(COALESCE(ps.field_goals_attempted, 0)) AS fga,
          SUM(COALESCE(ps.three_pointers_made, 0)) AS three_pm,
          SUM(COALESCE(ps.three_pointers_attempted, 0)) AS three_pa,
          SUM(COALESCE(ps.free_throws_made, 0)) AS ftm,
          SUM(COALESCE(ps.free_throws_attempted, 0)) AS fta
        FROM player_stats ps
        JOIN players p ON p.player_id = ps.player_id
        JOIN games g ON g.game_id = ps.game_id
          AND (g.home_team_id = p.team_id OR g.away_team_id = p.team_id)
        WHERE g.league_id = ?
          AND (
            g.status = 'completed'
            OR (g.status = 'canceled' AND EXISTS (
              SELECT 1 FROM game_cancellation_records cancellation
              WHERE cancellation.game_id = g.game_id AND cancellation.confirmed_at IS NOT NULL
            ))
          )
        GROUP BY p.team_id
      ) player_totals ON player_totals.team_id = t.team_id
      WHERE t.league_id = ?
    `, [leagueId, leagueId, leagueId, leagueId])
    res.json(rows)
  } catch (err) {
    console.error('[Teams] failed to fetch team leaders', err)
    res.status(500).json({ message: 'Failed to fetch team leaders.' })
  }
})

// GET /api/teams
router.get('/', async (req, res) => {
  const { league_id } = req.query
  try {
    let query = 'SELECT * FROM teams'
    const params = []
    if (league_id) { query += ' WHERE league_id = ?'; params.push(league_id) }
    query += ' ORDER BY team_name'
    const [rows] = await db.query(query, params)
    res.json(rows)
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch teams.' })
  }
})

// GET /api/teams/:teamId/roster — verified roster with per-game box-score stats
router.get('/:teamId/roster', async (req, res) => {
  const teamId = Number(req.params.teamId)
  if (!Number.isSafeInteger(teamId) || teamId < 1) {
    return res.status(400).json({ message: 'Invalid team ID.' })
  }

  try {
    const [[team]] = await db.query(
      'SELECT team_id, team_name, division, league_id FROM teams WHERE team_id = ?',
      [teamId]
    )
    if (!team) return res.status(404).json({ message: 'Team not found.' })

    const [players] = await db.query(`
      SELECT
        p.player_id, p.name, p.jersey_number, p.position, p.profile_picture,
        COALESCE(stats.games_played, 0) AS games_played,
        COALESCE(stats.ppg, 0) AS ppg,
        COALESCE(stats.fgm, 0) AS fgm,
        COALESCE(stats.fga, 0) AS fga,
        COALESCE(stats.fg_pct, 0) AS fg_pct,
        COALESCE(stats.three_pm, 0) AS three_pm,
        COALESCE(stats.three_pa, 0) AS three_pa,
        COALESCE(stats.three_pct, 0) AS three_pct,
        COALESCE(stats.ftm, 0) AS ftm,
        COALESCE(stats.fta, 0) AS fta,
        COALESCE(stats.ft_pct, 0) AS ft_pct,
        COALESCE(stats.rpg, 0) AS rpg,
        COALESCE(stats.apg, 0) AS apg,
        COALESCE(stats.topg, 0) AS topg,
        COALESCE(stats.spg, 0) AS spg,
        COALESCE(stats.bpg, 0) AS bpg
      FROM players p
      LEFT JOIN (
        SELECT
          ps.player_id,
          SUM(COALESCE(ps.played, 0)) AS games_played,
          ROUND(SUM(COALESCE(ps.points, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS ppg,
          ROUND(SUM(COALESCE(ps.field_goals_made, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS fgm,
          ROUND(SUM(COALESCE(ps.field_goals_attempted, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS fga,
          ROUND(100 * SUM(COALESCE(ps.field_goals_made, 0)) / NULLIF(SUM(COALESCE(ps.field_goals_attempted, 0)), 0), 1) AS fg_pct,
          ROUND(SUM(COALESCE(ps.three_pointers_made, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS three_pm,
          ROUND(SUM(COALESCE(ps.three_pointers_attempted, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS three_pa,
          ROUND(100 * SUM(COALESCE(ps.three_pointers_made, 0)) / NULLIF(SUM(COALESCE(ps.three_pointers_attempted, 0)), 0), 1) AS three_pct,
          ROUND(SUM(COALESCE(ps.free_throws_made, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS ftm,
          ROUND(SUM(COALESCE(ps.free_throws_attempted, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS fta,
          ROUND(100 * SUM(COALESCE(ps.free_throws_made, 0)) / NULLIF(SUM(COALESCE(ps.free_throws_attempted, 0)), 0), 1) AS ft_pct,
          ROUND(SUM(COALESCE(ps.rebounds, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS rpg,
          ROUND(SUM(COALESCE(ps.assists, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS apg,
          ROUND(SUM(COALESCE(ps.turnovers, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS topg,
          ROUND(SUM(COALESCE(ps.steals, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS spg,
          ROUND(SUM(COALESCE(ps.blocks, 0)) / NULLIF(SUM(COALESCE(ps.played, 0)), 0), 1) AS bpg
        FROM player_stats ps
        JOIN players stat_player ON stat_player.player_id = ps.player_id
        JOIN games g ON g.game_id = ps.game_id
          AND (g.home_team_id = stat_player.team_id OR g.away_team_id = stat_player.team_id)
        LEFT JOIN game_cancellation_records cancellation ON cancellation.game_id = g.game_id
        WHERE g.status = 'completed'
          OR (g.status = 'canceled' AND cancellation.confirmed_at IS NOT NULL)
        GROUP BY ps.player_id
      ) stats ON stats.player_id = p.player_id
      WHERE p.team_id = ? AND p.verification_status = 'verified'
      ORDER BY p.jersey_number, p.name
    `, [teamId])
    res.json({ team, players })
  } catch (err) {
    console.error('[Teams] failed to fetch team roster', err)
    res.status(500).json({ message: 'Failed to fetch team roster.' })
  }
})

// POST /api/teams — add team (admin only)
router.post('/', authMiddleware, adminOnly, async (req, res) => {
  const { team_name, league_id, division } = req.body
  if (!team_name || !league_id) return res.status(400).json({ message: 'Team name and league are required.' })
  try {
    const [[league]] = await db.query('SELECT league_id, status FROM leagues WHERE league_id = ?', [league_id])
    if (!league) return res.status(400).json({ message: 'Selected league does not exist.' })
    if (league.status === 'active') {
      return res.status(409).json({ message: 'Teams cannot be added after a league becomes active.' })
    }

    const [result] = await db.query(
      'INSERT INTO teams (team_name, league_id, division) VALUES (?, ?, ?)',
      [team_name, league_id, division || 'Open']
    )
    res.status(201).json({
      message: 'Team added. Register at least 5 verified players before including it in the league.',
      team_id: result.insertId
    })
  } catch (err) {
    res.status(500).json({ message: 'Failed to add team.' })
  }
})

module.exports = router
