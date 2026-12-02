const router = require('express').Router()
const db = require('../config/db')
const { authMiddleware, adminOnly } = require('../middleware/auth')
const { sendGameNotificationEmail } = require('../config/mailer')
const { getTeamsBelowMinimum, formatRosterMinimumError } = require('../services/teamRosterRules')
const { deleteGameRecord } = require('../services/gameDeletion')

// GET /api/games — get all games (with team names)
router.get('/', async (req, res) => {
  const { status } = req.query
  try {
    let query = `
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name,
        l.name AS league_name,
        l.status AS league_status,
        b.bracket_id IS NOT NULL AND b.deleted_at IS NULL AS in_active_bracket,
        ht.division
      FROM games g
      JOIN teams ht ON g.home_team_id = ht.team_id
      JOIN teams at ON g.away_team_id = at.team_id
      JOIN leagues l ON g.league_id = l.league_id
      LEFT JOIN brackets b ON b.bracket_id = g.bracket_id
    `
    const params = []
    if (status) { query += ' WHERE g.status = ?'; params.push(status) }
    query += ' ORDER BY g.scheduled_time DESC'

    const [rows] = await db.query(query, params)
    res.json(rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to fetch games.' })
  }
})

// GET /api/games/highlights — active and recently ended, non-archived games.
router.get('/highlights', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name,
        l.name AS league_name,
        ht.division
      FROM games g
      JOIN teams ht ON g.home_team_id = ht.team_id
      JOIN teams at ON g.away_team_id = at.team_id
      JOIN leagues l ON g.league_id = l.league_id
      WHERE g.archived_at IS NULL
        AND (
          g.status IN ('upcoming', 'live', 'halftime')
          OR (
            g.status IN ('completed', 'forfeited')
            AND g.ended_at <= NOW()
            AND g.ended_at >= NOW() - INTERVAL 7 DAY
          )
        )
      ORDER BY g.scheduled_time DESC
    `)
    res.json(rows)
  } catch (err) {
    console.error('[Games] highlights feed fetch failed', err)
    res.status(500).json({ message: 'Failed to fetch highlights games.' })
  }
})

// GET /api/games/:id
router.get('/:id', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name,
        l.name AS league_name,
        ht.division
      FROM games g
      JOIN teams ht ON g.home_team_id = ht.team_id
      JOIN teams at ON g.away_team_id = at.team_id
      JOIN leagues l ON g.league_id = l.league_id
      WHERE g.game_id = ?
    `, [req.params.id])
    if (rows.length === 0) return res.status(404).json({ message: 'Game not found.' })
    res.json(rows[0])
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch game.' })
  }
})

// POST /api/games — create game (admin only)
router.post('/', authMiddleware, adminOnly, async (req, res) => {
  const { league_id, home_team_id, away_team_id, venue, scheduled_time } = req.body
  if (!league_id || !home_team_id || !away_team_id || !scheduled_time)
    return res.status(400).json({ message: 'Missing required fields.' })
  try {
    const [teams] = await db.query(
      'SELECT team_id, league_id FROM teams WHERE team_id IN (?, ?)',
      [home_team_id, away_team_id]
    )
    if (teams.length !== 2) return res.status(400).json({ message: 'Both selected teams must exist.' })
    if (teams.some((team) => String(team.league_id) !== String(league_id))) {
      return res.status(400).json({ message: 'Both teams must belong to the selected league.' })
    }

    const understaffedTeams = await getTeamsBelowMinimum(db, league_id, [home_team_id, away_team_id])
    if (understaffedTeams.length) {
      return res.status(409).json({ message: formatRosterMinimumError(understaffedTeams) })
    }

    const [result] = await db.query(
      'INSERT INTO games (league_id, home_team_id, away_team_id, venue, scheduled_time) VALUES (?, ?, ?, ?, ?)',
      [league_id, home_team_id, away_team_id, venue, scheduled_time]
    )

    // Fetch team names and league name for announcement
    const [gameData] = await db.query(`
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name,
        l.name AS league_name
      FROM games g
      JOIN teams ht ON g.home_team_id = ht.team_id
      JOIN teams at ON g.away_team_id = at.team_id
      JOIN leagues l ON g.league_id = l.league_id
      WHERE g.game_id = ?
    `, [result.insertId])

    const game = gameData[0]
    const gameDate = new Date(game.scheduled_time).toLocaleDateString('en-US', { 
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    })
    const gameTime = new Date(game.scheduled_time).toLocaleTimeString('en-US', { 
      hour: '2-digit', minute: '2-digit'
    })

    // Create announcement for fans
    const announcementTitle = `🏀 Game Scheduled: ${game.home_team_name} vs ${game.away_team_name}`
    const announcementMessage = `${game.league_name}\n\n${game.home_team_name} will face ${game.away_team_name}\n\n📅 Date: ${gameDate}\n⏰ Time: ${gameTime}\n📍 Venue: ${game.venue || 'TBA'}`
    
    await db.query(
      'INSERT INTO announcements (title, message, type, author_id) VALUES (?, ?, ?, ?)',
      [announcementTitle, announcementMessage, 'schedule', req.user.id]
    )

    try {
      const [users] = await db.query(
        "SELECT email, username FROM users WHERE status = 'approved' AND email IS NOT NULL AND email <> ''"
      )
      await Promise.allSettled(
        users.map((user) => sendGameNotificationEmail(
          user.email,
          announcementTitle,
          announcementMessage,
          user.username
        ))
      )
    } catch (mailErr) {
      console.error('[Games] bulk game notification email failed:', mailErr)
    }

    // Emit Socket.IO event to notify fans in real-time
    const io = req.app.get('io')
    io?.emit('gameScheduled', {
      game_id: game.game_id,
      title: announcementTitle,
      message: announcementMessage,
      scheduled_time: game.scheduled_time
    })

    res.status(201).json({ message: 'Game created and fans notified.', game_id: result.insertId })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to create game.' })
  }
})

// PUT /api/games/:id/score — update score (admin only)
router.put('/:id/score', authMiddleware, adminOnly, async (req, res) => {
  const { home_score, away_score, current_quarter, status } = req.body
  const gameId = Number(req.params.id)
  const finalHomeScore = Number(home_score)
  const finalAwayScore = Number(away_score)
  const requestedQuarter = current_quarter !== undefined ? Number(current_quarter) : null
  if (!Number.isSafeInteger(gameId) || gameId < 1 ||
      !Number.isSafeInteger(finalHomeScore) || finalHomeScore < 0 ||
      !Number.isSafeInteger(finalAwayScore) || finalAwayScore < 0 ||
      (requestedQuarter !== null && (!Number.isInteger(requestedQuarter) || requestedQuarter < 1 || requestedQuarter > 4))) {
    return res.status(400).json({ message: 'Invalid game score or quarter.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(
      'SELECT status, current_quarter FROM games WHERE game_id = ? FOR UPDATE',
      [gameId]
    )
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (!['live', 'halftime'].includes(game.status)) {
      await connection.rollback()
      return res.status(409).json({ message: 'Only an active game can be updated.' })
    }

    const finalQuarter = requestedQuarter ?? Number(game.current_quarter || 1)
    const currentQuarter = Number(game.current_quarter || 1)
    if (finalQuarter < currentQuarter || finalQuarter > currentQuarter + 1) {
      await connection.rollback()
      return res.status(400).json({ message: 'Advance the game one quarter at a time.' })
    }
    const finalStatus = status || game.status
    if (!['live', 'halftime'].includes(finalStatus)) {
      await connection.rollback()
      return res.status(400).json({ message: 'The score endpoint cannot end or cancel a game.' })
    }

    if (finalQuarter > currentQuarter) {
      await connection.query(`
        INSERT IGNORE INTO player_stat_quarter_baselines (
          game_id, player_id, quarter, played, points,
          field_goals_made, field_goals_attempted,
          three_pointers_made, three_pointers_attempted,
          free_throws_made, free_throws_attempted,
          offensive_rebounds, defensive_rebounds, rebounds,
          assists, steals, blocks, turnovers, fouls
        )
        SELECT game_id, player_id, ?, COALESCE(played, 0), COALESCE(points, 0),
               COALESCE(field_goals_made, 0), COALESCE(field_goals_attempted, 0),
               COALESCE(three_pointers_made, 0), COALESCE(three_pointers_attempted, 0),
               COALESCE(free_throws_made, 0), COALESCE(free_throws_attempted, 0),
               COALESCE(offensive_rebounds, 0), COALESCE(defensive_rebounds, 0),
               COALESCE(rebounds, 0), COALESCE(assists, 0), COALESCE(steals, 0),
               COALESCE(blocks, 0), COALESCE(turnovers, 0), COALESCE(fouls, 0)
        FROM player_stats
        WHERE game_id = ?
      `, [finalQuarter, gameId])
    }

    await connection.query(
      'UPDATE games SET home_score = ?, away_score = ?, current_quarter = ?, status = ? WHERE game_id = ?',
      [finalHomeScore, finalAwayScore, finalQuarter, finalStatus, gameId]
    )
    await connection.commit()

    const io = req.app.get('io')
    const payload = {
      gameId,
      homeScore: finalHomeScore,
      awayScore: finalAwayScore,
      currentQuarter: finalQuarter,
      status: finalStatus,
    }

    io?.to(`game_${gameId}`).emit('scoreUpdate', payload)
    io?.to(`game_${gameId}`).emit('statusUpdate', payload)
    io?.emit('scheduleUpdated', { action: 'score_changed', ...payload })

    res.json({ message: 'Score updated.' })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Games] score update failed', err)
    res.status(500).json({ message: 'Failed to update score.' })
  } finally {
    connection?.release()
  }
})

// PATCH /api/games/:id — update game details with announcement (admin only)
router.patch('/:id', authMiddleware, adminOnly, async (req, res) => {
  const { venue, scheduled_time } = req.body
  try {
    // Get current game data
    const [currentGame] = await db.query(`
      SELECT g.*, 
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name,
        l.name AS league_name
      FROM games g
      JOIN teams ht ON g.home_team_id = ht.team_id
      JOIN teams at ON g.away_team_id = at.team_id
      JOIN leagues l ON g.league_id = l.league_id
      WHERE g.game_id = ?
    `, [req.params.id])

    if (currentGame.length === 0) {
      return res.status(404).json({ message: 'Game not found.' })
    }

    const game = currentGame[0]

    // Update game details
    const updates = []
    const values = []
    if (venue !== undefined) { updates.push('venue = ?'); values.push(venue) }
    if (scheduled_time !== undefined) { updates.push('scheduled_time = ?'); values.push(scheduled_time) }

    if (updates.length === 0) {
      return res.status(400).json({ message: 'No fields to update.' })
    }

    values.push(req.params.id)
    await db.query(`UPDATE games SET ${updates.join(', ')} WHERE game_id = ?`, values)

    // If scheduled_time changed, create announcement
    if (scheduled_time && scheduled_time !== game.scheduled_time) {
      const gameDate = new Date(scheduled_time).toLocaleDateString('en-US', { 
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
      })
      const gameTime = new Date(scheduled_time).toLocaleTimeString('en-US', { 
        hour: '2-digit', minute: '2-digit'
      })

      const announcementTitle = `📅 Game Rescheduled: ${game.home_team_name} vs ${game.away_team_name}`
      const announcementMessage = `${game.league_name}\n\nThe game has been rescheduled!\n\n${game.home_team_name} vs ${game.away_team_name}\n\n📅 New Date: ${gameDate}\n⏰ New Time: ${gameTime}\n📍 Venue: ${venue || game.venue || 'TBA'}`
      
      await db.query(
        'INSERT INTO announcements (title, message, type, author_id) VALUES (?, ?, ?, ?)',
        [announcementTitle, announcementMessage, 'schedule', req.user.id]
      )

      try {
        const [users] = await db.query(
          "SELECT email, username FROM users WHERE status = 'approved' AND email IS NOT NULL AND email <> ''"
        )
        await Promise.allSettled(
          users.map((user) => sendGameNotificationEmail(
            user.email,
            announcementTitle,
            announcementMessage,
            user.username
          ))
        )
      } catch (mailErr) {
        console.error('[Games] bulk reschedule notification email failed:', mailErr)
      }

      // Emit Socket.IO event
      const io = req.app.get('io')
      io?.emit('gameRescheduled', {
        game_id: game.game_id,
        title: announcementTitle,
        message: announcementMessage,
        scheduled_time: scheduled_time
      })
    }

    res.json({ message: 'Game updated.' })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to update game.' })
  }
})

// GET /api/games/:id/stats — get all player stats for a game
router.get('/:id/stats', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT ps.stat_id, ps.game_id, ps.player_id,
             COALESCE(ps.played, 0) AS played,
             COALESCE(ps.points, 0) AS points,
             COALESCE(ps.field_goals_made, 0) AS field_goals_made,
             COALESCE(ps.field_goals_attempted, 0) AS field_goals_attempted,
             COALESCE(ps.three_pointers_made, 0) AS three_pointers_made,
             COALESCE(ps.three_pointers_attempted, 0) AS three_pointers_attempted,
             COALESCE(ps.free_throws_made, 0) AS free_throws_made,
             COALESCE(ps.free_throws_attempted, 0) AS free_throws_attempted,
             COALESCE(ps.offensive_rebounds, 0) AS offensive_rebounds,
             COALESCE(ps.defensive_rebounds, 0) AS defensive_rebounds,
             COALESCE(ps.rebounds, 0) AS rebounds,
             COALESCE(ps.assists, 0) AS assists,
             COALESCE(ps.steals, 0) AS steals,
             COALESCE(ps.blocks, 0) AS blocks,
             COALESCE(ps.fouls, 0) AS fouls,
             COALESCE(ps.turnovers, 0) AS turnovers,
             p.name, p.jersey_number, p.position, p.team_id,
             t.team_name
      FROM player_stats ps
      JOIN players p ON ps.player_id = p.player_id
      LEFT JOIN teams t ON p.team_id = t.team_id
      WHERE ps.game_id = ?
      ORDER BY p.name
    `, [req.params.id])
    res.json(rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to fetch game stats.' })
  }
})

// DELETE /api/games/:id — delete game and associated announcement (admin only)
router.delete('/:id', authMiddleware, adminOnly, async (req, res) => {
  const gameId = Number(req.params.id)
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    return res.status(400).json({ message: 'Invalid game ID.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(`
      SELECT g.game_id, g.league_id, g.bracket_id,
        b.bracket_id AS tournament_bracket_id, b.deleted_at AS bracket_deleted_at,
        l.status AS league_status,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name
      FROM games g
      LEFT JOIN brackets b ON b.bracket_id = g.bracket_id
      LEFT JOIN leagues l ON l.league_id = g.league_id
      LEFT JOIN teams ht ON ht.team_id = g.home_team_id
      LEFT JOIN teams at ON at.team_id = g.away_team_id
      WHERE g.game_id = ?
      FOR UPDATE
    `, [gameId])
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }

    const activeTournamentGame =
      (game.tournament_bracket_id && !game.bracket_deleted_at) ||
      game.league_status === 'active'
    if (activeTournamentGame && req.body?.confirm_active_game_delete !== true) {
      await connection.rollback()
      return res.status(409).json({
        message: 'Confirm deletion of this game from an active tournament or league.',
        requires_confirmation: true,
      })
    }

    const deletedCount = await deleteGameRecord(connection, gameId)
    if (deletedCount === 0) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    let bracketGames = null
    if (game.tournament_bracket_id) {
      const [remainingBracketGames] = await connection.query(`
        SELECT g.*,
          ht.team_name AS home_team_name,
          at.team_name AS away_team_name
        FROM games g
        LEFT JOIN teams ht ON ht.team_id = g.home_team_id
        LEFT JOIN teams at ON at.team_id = g.away_team_id
        WHERE g.bracket_id = ?
        ORDER BY g.bracket_round, g.bracket_slot, g.game_id
      `, [game.tournament_bracket_id])
      bracketGames = remainingBracketGames
    }
    await connection.commit()

    // Emit Socket.IO event
    const io = req.app.get('io')
    io?.emit('scheduleUpdated', { action: 'deleted', gameId, bracket_id: game.bracket_id })
    if (bracketGames) {
      io?.emit('bracketUpdated', { league_id: game.league_id, games: bracketGames })
    }
    io?.emit('gameDeleted', {
      game_id: gameId,
      matchup: `${game.home_team_name} vs ${game.away_team_name}`
    })

    res.json({ message: 'Game and its associated records deleted.' })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error(err)
    res.status(500).json({ message: 'Failed to delete game.' })
  } finally {
    connection?.release()
  }
})

module.exports = router
