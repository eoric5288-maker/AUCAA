const express = require('express')
const router = express.Router()
const db = require('../config/db')
const { authMiddleware, adminOnly } = require('../middleware/auth')

// Utility: Format CSV values
const formatCsvValue = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`

// Utility: Generate CSV from data
const generateCsv = (headers, rows) => {
  const headerRow = headers.map(formatCsvValue).join(',')
  const dataRows = rows.map((row) => row.map(formatCsvValue).join(','))
  return [headerRow, ...dataRows].join('\n')
}

// Utility: Generate PDF (simple text-based)
const generatePdf = (title, headers, rows) => {
  // For PDF, we'll use a simple format that can be opened with any PDF viewer
  // In production, use pdfkit or similar
  let content = `${title}\n`
  content += `Generated: ${new Date().toLocaleString()}\n\n`
  
  // Headers
  const colWidths = headers.map((h) => Math.max(h.length, 15))
  content += headers.map((h, i) => h.padEnd(colWidths[i])).join(' | ')
  content += '\n'
  content += headers.map((h, i) => '-'.repeat(colWidths[i])).join('-+-')
  content += '\n'
  
  // Rows
  rows.forEach((row) => {
    content += row.map((v, i) => String(v).padEnd(colWidths[i])).join(' | ')
    content += '\n'
  })
  
  return content
}

// Report 1: Standings Report
router.get('/standings/:league_id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { league_id } = req.params
    const { format = 'csv' } = req.query

    // Fetch league info
    const [leagues] = await db.query(
      'SELECT name, season FROM leagues WHERE league_id = ?',
      [league_id]
    )
    const league = leagues[0]
    if (!league) return res.status(404).json({ error: 'League not found' })

    // Fetch standings
    const [standings] = await db.query(
      `SELECT t.team_name,
              COALESCE(COUNT(CASE WHEN g.home_team_id = t.team_id AND g.status = 'completed' AND g.home_score > g.away_score THEN 1 END), 0) +
              COALESCE(COUNT(CASE WHEN g.away_team_id = t.team_id AND g.status = 'completed' AND g.away_score > g.home_score THEN 1 END), 0) as wins,
              COALESCE(COUNT(CASE WHEN g.home_team_id = t.team_id AND g.status = 'completed' AND g.home_score < g.away_score THEN 1 END), 0) +
              COALESCE(COUNT(CASE WHEN g.away_team_id = t.team_id AND g.status = 'completed' AND g.away_score < g.home_score THEN 1 END), 0) as losses,
              COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.home_score ELSE 0 END) + 
                       SUM(CASE WHEN g.away_team_id = t.team_id THEN g.away_score ELSE 0 END), 0) as points_for,
              COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.away_score ELSE 0 END) + 
                       SUM(CASE WHEN g.away_team_id = t.team_id THEN g.home_score ELSE 0 END), 0) as points_against
       FROM teams t
       LEFT JOIN games g ON (g.home_team_id = t.team_id OR g.away_team_id = t.team_id) AND g.league_id = ?
       WHERE t.league_id = ?
       GROUP BY t.team_id, t.team_name
       ORDER BY wins DESC, (
         COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.home_score ELSE 0 END) + 
                  SUM(CASE WHEN g.away_team_id = t.team_id THEN g.away_score ELSE 0 END), 0) -
         COALESCE(SUM(CASE WHEN g.home_team_id = t.team_id THEN g.away_score ELSE 0 END) + 
                  SUM(CASE WHEN g.away_team_id = t.team_id THEN g.home_score ELSE 0 END), 0)
       ) DESC`,
      [league_id, league_id]
    )

    const headers = ['Team', 'Wins', 'Losses', 'Points For', 'Points Against', 'Point Diff']
    const rows = standings.map((s) => {
      const wins = Number(s.wins) || 0
      const losses = Number(s.losses) || 0
      const pf = Number(s.points_for) || 0
      const pa = Number(s.points_against) || 0
      return [
        s.team_name || 'Unknown',
        wins.toString(),
        losses.toString(),
        pf.toString(),
        pa.toString(),
        (pf - pa).toString()
      ]
    })

    const title = `Standings Report - ${league.name} (${league.season || 'Season TBA'})`
    const content = format === 'pdf' ? generatePdf(title, headers, rows) : generateCsv(headers, rows)
    const filename = `standings-${league_id}-${new Date().getTime()}.${format === 'pdf' ? 'txt' : 'csv'}`

    res.setHeader('Content-Type', format === 'pdf' ? 'text/plain' : 'text/csv')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(content)
  } catch (error) {
    console.error('Standings Report error:', error.message, error.stack)
    res.status(500).json({ error: error.message })
  }
})

// Report 2: Player Statistics Report
router.get('/players/:league_id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { league_id } = req.params
    const { format = 'csv' } = req.query

    // Fetch league info
    const [leagues] = await db.query(
      'SELECT name, season FROM leagues WHERE league_id = ?',
      [league_id]
    )
    const league = leagues[0]
    if (!league) return res.status(404).json({ error: 'League not found' })

    // Fetch player stats
    const [players] = await db.query(
      `SELECT p.player_id, p.name, p.position, t.team_name,
              COALESCE(SUM(gs.played), 0) AS games_played,
              COALESCE(ROUND(SUM(gs.points) / NULLIF(SUM(gs.played), 0), 1), 0) AS ppg,
              COALESCE(ROUND(SUM(gs.field_goals_made) / NULLIF(SUM(gs.played), 0), 1), 0) AS fgm,
              COALESCE(ROUND(SUM(gs.field_goals_attempted) / NULLIF(SUM(gs.played), 0), 1), 0) AS fga,
              COALESCE(ROUND(100 * SUM(gs.field_goals_made) / NULLIF(SUM(gs.field_goals_attempted), 0), 1), 0) AS fg_pct,
              COALESCE(ROUND(SUM(gs.three_pointers_made) / NULLIF(SUM(gs.played), 0), 1), 0) AS three_pm,
              COALESCE(ROUND(SUM(gs.three_pointers_attempted) / NULLIF(SUM(gs.played), 0), 1), 0) AS three_pa,
              COALESCE(ROUND(100 * SUM(gs.three_pointers_made) / NULLIF(SUM(gs.three_pointers_attempted), 0), 1), 0) AS three_pct,
              COALESCE(ROUND(SUM(gs.free_throws_made) / NULLIF(SUM(gs.played), 0), 1), 0) AS ftm,
              COALESCE(ROUND(SUM(gs.free_throws_attempted) / NULLIF(SUM(gs.played), 0), 1), 0) AS fta,
              COALESCE(ROUND(100 * SUM(gs.free_throws_made) / NULLIF(SUM(gs.free_throws_attempted), 0), 1), 0) AS ft_pct,
              COALESCE(ROUND(SUM(gs.offensive_rebounds) / NULLIF(SUM(gs.played), 0), 1), 0) AS oreb,
              COALESCE(ROUND(SUM(gs.defensive_rebounds) / NULLIF(SUM(gs.played), 0), 1), 0) AS dreb,
              COALESCE(ROUND(SUM(gs.rebounds) / NULLIF(SUM(gs.played), 0), 1), 0) AS rpg,
              COALESCE(ROUND(SUM(gs.assists) / NULLIF(SUM(gs.played), 0), 1), 0) AS apg,
              COALESCE(ROUND(SUM(gs.turnovers) / NULLIF(SUM(gs.played), 0), 1), 0) AS topg,
              COALESCE(ROUND(SUM(gs.steals) / NULLIF(SUM(gs.played), 0), 1), 0) AS spg,
              COALESCE(ROUND(SUM(gs.blocks) / NULLIF(SUM(gs.played), 0), 1), 0) AS bpg,
              COALESCE(ROUND(SUM(gs.fouls) / NULLIF(SUM(gs.played), 0), 1), 0) AS pfpg,
              COALESCE(SUM(gs.double_double), 0) AS double_doubles,
              COALESCE(SUM(gs.triple_double), 0) AS triple_doubles
       FROM players p
       JOIN teams t ON p.team_id = t.team_id
       LEFT JOIN (
         SELECT ps.player_id, ps.game_id,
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
         WHERE g.league_id = ?
           AND (g.status = 'completed' OR (g.status = 'canceled' AND cancellation.confirmed_at IS NOT NULL))
         GROUP BY ps.player_id, ps.game_id
       ) gs ON gs.player_id = p.player_id
       WHERE t.league_id = ?
       GROUP BY p.player_id, p.name, p.position, t.team_name
       ORDER BY ppg DESC, p.name ASC`,
      [league_id, league_id]
    )

    const headers = [
      'Player', 'Position', 'Team', 'GP', 'PTS', 'FGM', 'FGA', 'FG%',
      '3PM', '3PA', '3P%', 'FTM', 'FTA', 'FT%', 'OREB', 'DREB', 'REB',
      'AST', 'TOV', 'STL', 'BLK', 'PF', 'DD2', 'TD3',
    ]
    const rows = players.map((p) => [
      p.name || 'Unknown',
      p.position || 'N/A',
      p.team_name || 'N/A',
      String(Number(p.games_played) || 0),
      Number(p.ppg || 0).toFixed(1),
      Number(p.fgm || 0).toFixed(1),
      Number(p.fga || 0).toFixed(1),
      `${Number(p.fg_pct || 0).toFixed(1)}%`,
      Number(p.three_pm || 0).toFixed(1),
      Number(p.three_pa || 0).toFixed(1),
      `${Number(p.three_pct || 0).toFixed(1)}%`,
      Number(p.ftm || 0).toFixed(1),
      Number(p.fta || 0).toFixed(1),
      `${Number(p.ft_pct || 0).toFixed(1)}%`,
      Number(p.oreb || 0).toFixed(1),
      Number(p.dreb || 0).toFixed(1),
      Number(p.rpg || 0).toFixed(1),
      Number(p.apg || 0).toFixed(1),
      Number(p.topg || 0).toFixed(1),
      Number(p.spg || 0).toFixed(1),
      Number(p.bpg || 0).toFixed(1),
      Number(p.pfpg || 0).toFixed(1),
      String(Number(p.double_doubles) || 0),
      String(Number(p.triple_doubles) || 0),
    ])

    const title = `Player Statistics Report - ${league.name} (${league.season || 'Season TBA'})`
    const content = format === 'pdf' ? generatePdf(title, headers, rows) : generateCsv(headers, rows)
    const filename = `players-${league_id}-${new Date().getTime()}.${format === 'pdf' ? 'txt' : 'csv'}`

    res.setHeader('Content-Type', format === 'pdf' ? 'text/plain' : 'text/csv')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(content)
  } catch (error) {
    console.error('Player Stats Report error:', error.message, error.stack)
    res.status(500).json({ error: error.message })
  }
})

// Report 3: Game Statistics Report
router.get('/games/:league_id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { league_id } = req.params
    const { format = 'csv' } = req.query

    // Fetch league info
    const [leagues] = await db.query(
      'SELECT name, season FROM leagues WHERE league_id = ?',
      [league_id]
    )
    const league = leagues[0]
    if (!league) return res.status(404).json({ error: 'League not found' })

    // Fetch completed games
    const [games] = await db.query(
      `SELECT DATE_FORMAT(g.scheduled_time, '%Y-%m-%d %H:%i') as date_time,
              ht.team_name as home_team, g.home_score, at.team_name as away_team, g.away_score,
              g.venue, g.status
       FROM games g
       JOIN teams ht ON g.home_team_id = ht.team_id
       JOIN teams at ON g.away_team_id = at.team_id
       WHERE g.league_id = ? AND g.status IN ('completed', 'live', 'halftime')
       ORDER BY g.scheduled_time DESC`,
      [league_id]
    )

    const headers = ['Date/Time', 'Home Team', 'Score', 'Away Team', 'Score', 'Venue', 'Status']
    const rows = games.map((g) => {
      const homeScore = Number(g.home_score) || 0
      const awayScore = Number(g.away_score) || 0
      return [
        g.date_time || 'TBA',
        g.home_team || 'Unknown',
        homeScore.toString(),
        g.away_team || 'Unknown',
        awayScore.toString(),
        g.venue || 'N/A',
        g.status || 'Unknown'
      ]
    })

    const title = `Game Statistics Report - ${league.name} (${league.season || 'Season TBA'})`
    const content = format === 'pdf' ? generatePdf(title, headers, rows) : generateCsv(headers, rows)
    const filename = `games-${league_id}-${new Date().getTime()}.${format === 'pdf' ? 'txt' : 'csv'}`

    res.setHeader('Content-Type', format === 'pdf' ? 'text/plain' : 'text/csv')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(content)
  } catch (error) {
    console.error('Game Stats Report error:', error.message, error.stack)
    res.status(500).json({ error: error.message })
  }
})

// Report 4: League Overview Report
router.get('/league-overview/:league_id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { league_id } = req.params
    const { format = 'csv' } = req.query

    // Fetch league info
    const [leagues] = await db.query(
      'SELECT name, season, status, format FROM leagues WHERE league_id = ?',
      [league_id]
    )
    const league = leagues[0]
    if (!league) return res.status(404).json({ error: 'League not found' })

    // Fetch aggregate stats
    const [stats] = await db.query(
      `SELECT 
        COUNT(DISTINCT t.team_id) as total_teams,
        COUNT(DISTINCT p.player_id) as total_players,
        COUNT(DISTINCT g.game_id) as total_games,
        COUNT(DISTINCT CASE WHEN g.status = 'completed' THEN g.game_id END) as completed_games,
        COUNT(DISTINCT CASE WHEN g.status = 'upcoming' THEN g.game_id END) as upcoming_games,
        COUNT(DISTINCT CASE WHEN g.status IN ('live', 'halftime') THEN g.game_id END) as live_games
       FROM leagues l
       LEFT JOIN teams t ON l.league_id = t.league_id
       LEFT JOIN players p ON t.team_id = p.team_id
       LEFT JOIN games g ON l.league_id = g.league_id
       WHERE l.league_id = ?`,
      [league_id]
    )

    const stat = stats[0]

    // Simple headers and rows format
    const content = `League Overview Report
Generated: ${new Date().toLocaleString()}
================================================

League: ${league.name}
Season: ${league.season || 'TBA'}
Status: ${league.status}
Format: ${league.format}

Statistics:
- Total Teams: ${stat.total_teams}
- Total Players: ${stat.total_players}
- Total Games: ${stat.total_games}
- Completed Games: ${stat.completed_games}
- Upcoming Games: ${stat.upcoming_games}
- Live/Halftime Games: ${stat.live_games}
================================================
`

    const filename = `overview-${league_id}-${new Date().getTime()}.${format === 'pdf' ? 'txt' : 'txt'}`

    res.setHeader('Content-Type', 'text/plain')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(content)
  } catch (error) {
    console.error('League Overview Report error:', error.message, error.stack)
    res.status(500).json({ error: error.message })
  }
})

module.exports = router
