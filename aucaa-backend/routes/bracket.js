const router = require('express').Router()
const db = require('../config/db')
const { authMiddleware, adminOnly } = require('../middleware/auth')
const {
  MIN_TEAM_COUNT,
  MAX_TEAM_COUNT,
  buildRoundRobinPlan,
  buildSingleEliminationPlan,
} = require('../services/tournamentGeneration')
const { parseLocalDateTime } = require('../services/scheduleDateTime')
const { getTeamsBelowMinimum, formatRosterMinimumError } = require('../services/teamRosterRules')
const { deleteGamesByBracket, deleteGamesByIds } = require('../services/gameDeletion')

async function permanentlyDeleteBracket(connection, bracket, userId) {
  const bracketId = Number(bracket.bracket_id)
  const leagueId = Number(bracket.league_id)
  const deletedGames = await deleteGamesByBracket(connection, bracketId)
  try {
    await connection.query(
      'INSERT INTO bracket_audit (bracket_id, league_id, action, user_id, note) VALUES (?, ?, ?, ?, ?)',
      [bracketId, leagueId, 'purge', userId || null, `Tournament purged with ${deletedGames} game(s).`]
    )
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') throw err
  }
  await connection.query('DELETE FROM brackets WHERE bracket_id = ?', [bracketId])
  return deletedGames
}

// GET /api/bracket/:league_id — return bracket games for a league
router.get('/:league_id', async (req, res) => {
  const leagueId = req.params.league_id
  try {
    // Prefer returning games for the latest active bracket if the `brackets` table exists
    let bracketsSupported = true
    let activeBracket = null
    try {
      const [[ab]] = await db.query('SELECT * FROM brackets WHERE league_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1', [leagueId])
      activeBracket = ab
    } catch (e) {
      bracketsSupported = false
    }

    if (bracketsSupported) {
      // If we have brackets support and an active bracket, return those games.
      if (activeBracket && activeBracket.bracket_id) {
        const [rows] = await db.query(`
          SELECT g.*,
            ht.team_name AS home_team_name,
            at.team_name AS away_team_name
          FROM games g
          LEFT JOIN teams ht ON g.home_team_id = ht.team_id
          LEFT JOIN teams at ON g.away_team_id = at.team_id
          WHERE g.bracket_id = ?
          ORDER BY g.bracket_round ASC, g.bracket_slot ASC, g.scheduled_time ASC
        `, [activeBracket.bracket_id])
        return res.json(rows)
      }
      // brackets supported but no active bracket -> return empty
      return res.json([])
    }

    // Legacy fallback when brackets not supported
    const [rows] = await db.query(`
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name
      FROM games g
      LEFT JOIN teams ht ON g.home_team_id = ht.team_id
      LEFT JOIN teams at ON g.away_team_id = at.team_id
      WHERE g.league_id = ? AND (g.bracket_round IS NOT NULL OR g.bracket_stage IS NOT NULL)
      ORDER BY g.bracket_round ASC, g.bracket_slot ASC, g.scheduled_time ASC
    `, [leagueId])
    res.json(rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to fetch bracket.' })
  }
})

// GET /api/bracket/:league_id/history — list previously archived tournaments
router.get('/:league_id/history', async (req, res) => {
  const leagueId = Number(req.params.league_id)
  if (!Number.isSafeInteger(leagueId) || leagueId < 1) {
    return res.status(400).json({ message: 'Invalid league ID.' })
  }

  try {
    const [brackets] = await db.query(`
      SELECT
        b.bracket_id,
        b.size,
        b.created_at,
        b.deleted_at,
        COUNT(g.game_id) AS games_count,
        COALESCE(SUM(g.status IN ('completed', 'forfeited')), 0) AS completed_games,
        CASE
          WHEN COALESCE(SUM(g.next_game_id IS NOT NULL OR g.bracket_stage IS NOT NULL), 0) > 0
            THEN 'elimination'
          ELSE 'round_robin'
        END AS format
      FROM brackets b
      LEFT JOIN games g ON g.bracket_id = b.bracket_id
      WHERE b.league_id = ? AND b.deleted_at IS NOT NULL
      GROUP BY b.bracket_id, b.size, b.created_at, b.deleted_at
      HAVING COUNT(g.game_id) > 0
      ORDER BY b.created_at DESC, b.bracket_id DESC
    `, [leagueId])
    res.json(brackets)
  } catch (err) {
    console.error('[Bracket] failed to fetch tournament history', err)
    res.status(500).json({ message: 'Failed to fetch tournament history.' })
  }
})

// GET /api/bracket/:league_id/history/:bracket_id — archived games for one tournament
router.get('/:league_id/history/:bracket_id', async (req, res) => {
  const leagueId = Number(req.params.league_id)
  const bracketId = Number(req.params.bracket_id)
  if (!Number.isSafeInteger(leagueId) || leagueId < 1 || !Number.isSafeInteger(bracketId) || bracketId < 1) {
    return res.status(400).json({ message: 'Invalid league or bracket ID.' })
  }

  try {
    const [[bracket]] = await db.query(`
      SELECT
        b.bracket_id,
        b.league_id,
        b.size,
        b.created_at,
        b.deleted_at,
        CASE
          WHEN EXISTS (
            SELECT 1 FROM games linked
            WHERE linked.bracket_id = b.bracket_id
              AND (linked.next_game_id IS NOT NULL OR linked.bracket_stage IS NOT NULL)
          ) THEN 'elimination'
          ELSE 'round_robin'
        END AS format
      FROM brackets b
      WHERE b.bracket_id = ? AND b.league_id = ? AND b.deleted_at IS NOT NULL
    `, [bracketId, leagueId])
    if (!bracket) return res.status(404).json({ message: 'Archived tournament not found.' })

    const [games] = await db.query(`
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name
      FROM games g
      LEFT JOIN teams ht ON g.home_team_id = ht.team_id
      LEFT JOIN teams at ON g.away_team_id = at.team_id
      WHERE g.bracket_id = ?
      ORDER BY g.bracket_round ASC, g.bracket_slot ASC, g.scheduled_time ASC, g.game_id ASC
    `, [bracketId])
    res.json({ bracket, games })
  } catch (err) {
    console.error('[Bracket] failed to fetch archived tournament', err)
    res.status(500).json({ message: 'Failed to fetch archived tournament.' })
  }
})

// POST /api/bracket/generate — admin only: generate a tournament for a league
// body: { league_id, size, format, start_time }
router.post('/generate', authMiddleware, adminOnly, async (req, res) => {
  const leagueId = Number(req.body?.league_id)
  const teamCount = Number(req.body?.size)
  const requestedFormat = req.body?.format
  const requestedStartTime = req.body?.start_time
  const validFormats = ['elimination', 'round_robin']

  if (!Number.isSafeInteger(leagueId) || leagueId < 1) {
    return res.status(400).json({ message: 'A valid league_id is required.' })
  }
  if (!Number.isInteger(teamCount) || teamCount < MIN_TEAM_COUNT || teamCount > MAX_TEAM_COUNT) {
    return res.status(400).json({ message: `Team count must be an integer from ${MIN_TEAM_COUNT} to ${MAX_TEAM_COUNT}.` })
  }
  if (requestedFormat !== undefined && !validFormats.includes(requestedFormat)) {
    return res.status(400).json({ message: 'Tournament format must be elimination or round_robin.' })
  }
  let scheduledStart = null
  if (requestedStartTime !== undefined) {
    scheduledStart = parseLocalDateTime(requestedStartTime)
    if (!scheduledStart) {
      return res.status(400).json({ message: 'Tournament start must be a valid local date and time.' })
    }
    if (scheduledStart.date < new Date()) {
      return res.status(400).json({ message: 'Tournament start must be now or in the future.' })
    }
  }

  let conn
  try {
    conn = await db.getConnection()
    await conn.beginTransaction()

    const [[league]] = await conn.query('SELECT league_id, format, status FROM leagues WHERE league_id = ?', [leagueId])
    if (!league) {
      await conn.rollback()
      return res.status(404).json({ message: 'League not found.' })
    }
    if (league.status === 'active') {
      await conn.rollback()
      return res.status(409).json({ message: 'Participating teams cannot be changed after a league becomes active.' })
    }

    const format = requestedFormat || league.format || 'elimination'
    if (!validFormats.includes(format)) {
      await conn.rollback()
      return res.status(400).json({ message: 'Tournament format must be elimination or round_robin.' })
    }

    const [seeds] = await conn.query(
      `SELECT s.team_id
       FROM standings_view s
       WHERE s.league_id = ?
       ORDER BY CAST(s.wins AS SIGNED) DESC, CAST(s.point_diff AS SIGNED) DESC,
         CAST(s.points_for AS SIGNED) DESC, CAST(s.points_against AS SIGNED) ASC, s.team_name
       LIMIT ?`,
      [leagueId, teamCount]
    )
    let teamIds = seeds.map(seed => seed.team_id)
    if (teamIds.length < teamCount) {
      const [fallback] = await conn.query(
        'SELECT team_id FROM teams WHERE league_id = ? ORDER BY team_name LIMIT ?',
        [leagueId, teamCount]
      )
      teamIds = fallback.map(team => team.team_id)
    }
    if (teamIds.length < teamCount) {
      await conn.rollback()
      return res.status(400).json({ message: `This league needs at least ${teamCount} teams to generate the tournament.` })
    }

    const understaffedTeams = await getTeamsBelowMinimum(conn, leagueId, teamIds)
    if (understaffedTeams.length) {
      await conn.rollback()
      return res.status(409).json({ message: formatRosterMinimumError(understaffedTeams) })
    }

    const plan = format === 'round_robin'
      ? buildRoundRobinPlan(teamIds)
      : buildSingleEliminationPlan(teamIds)
    const openingRound = format === 'elimination' && plan.preliminaryCount > 0 ? 0 : 1
    const scheduledTimeFor = game => scheduledStart && game.round === openingRound ? scheduledStart.mysqlValue : null

    await conn.query(
      'UPDATE brackets SET deleted_at = NOW() WHERE league_id = ? AND deleted_at IS NULL',
      [leagueId]
    )
    const [bracketResult] = await conn.query(
      'INSERT INTO brackets (league_id, size, created_by) VALUES (?, ?, ?)',
      [leagueId, teamCount, req.user?.id || null]
    )
    const bracketId = bracketResult.insertId

    await conn.query('UPDATE leagues SET format = ? WHERE league_id = ?', [format, leagueId])

    try {
      await conn.query(
        'INSERT INTO bracket_audit (bracket_id, league_id, action, user_id, note) VALUES (?, ?, ?, ?, ?)',
        [bracketId, leagueId, 'create', req.user?.id || null, `${format} tournament created for ${teamCount} teams.`]
      )
    } catch (err) {
      if (err.code !== 'ER_NO_SUCH_TABLE') throw err
      console.warn('Bracket audit table is unavailable; tournament generation will continue.')
    }

    const gameIds = new Map()
    if (format === 'round_robin') {
      const placeholders = plan.games.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')
      const values = plan.games.flatMap(game => [
        leagueId,
        game.homeTeamId,
        game.awayTeamId,
        'upcoming',
        scheduledTimeFor(game),
        game.round,
        game.slot,
        game.stage,
        bracketId,
        game.nextGameSide,
      ])
      await conn.query(
        `INSERT INTO games (
          league_id, home_team_id, away_team_id, status, scheduled_time, bracket_round, bracket_slot,
          bracket_stage, bracket_id, next_game_side
        ) VALUES ${placeholders}`,
        values
      )
    } else {
      for (const game of plan.games) {
        const [result] = await conn.query(
          `INSERT INTO games (
            league_id, home_team_id, away_team_id, status, scheduled_time, bracket_round, bracket_slot,
            bracket_stage, bracket_id, next_game_side
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            leagueId,
            game.homeTeamId,
            game.awayTeamId,
            'upcoming',
            scheduledTimeFor(game),
            game.round,
            game.slot,
            game.stage,
            bracketId,
            game.nextGameSide,
          ]
        )
        gameIds.set(game.key, result.insertId)
      }

      for (const game of plan.games) {
        if (!game.nextGameKey) continue
        const gameId = gameIds.get(game.key)
        const nextGameId = gameIds.get(game.nextGameKey)
        if (!gameId || !nextGameId) throw new Error(`Missing tournament progression mapping for ${game.key}.`)
        await conn.query('UPDATE games SET next_game_id = ? WHERE game_id = ?', [nextGameId, gameId])
      }
    }

    await conn.commit()
    const [bracketRows] = await conn.query(`
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name
      FROM games g
      LEFT JOIN teams ht ON g.home_team_id = ht.team_id
      LEFT JOIN teams at ON g.away_team_id = at.team_id
      WHERE g.bracket_id = ?
      ORDER BY g.bracket_round ASC, g.bracket_slot ASC, g.game_id ASC
    `, [bracketId])

    const io = req.app?.get('io')
    io?.emit('bracketUpdated', { league_id: String(leagueId), format, games: bracketRows })
    res.status(201).json({
      message: format === 'round_robin' ? 'Round-robin schedule generated.' : 'Bracket generated.',
      format,
      team_count: teamCount,
      scheduled_start: scheduledStart?.mysqlValue || null,
      scheduled_games: scheduledStart ? plan.games.filter(game => game.round === openingRound).length : 0,
      games: bracketRows,
    })
  } catch (err) {
    console.error(err)
    if (conn) {
      try { await conn.rollback() } catch (rollbackErr) { console.error('Tournament generation rollback failed:', rollbackErr) }
    }
    res.status(500).json({ message: 'Failed to generate tournament.' })
  } finally {
    if (conn) conn.release()
  }
})

// PUT /api/bracket/:game_id/advance — admin: set winner and advance to next_game
router.put('/:game_id/advance', authMiddleware, adminOnly, async (req, res) => {
  const gameId = req.params.game_id
  try {
    const [[game]] = await db.query('SELECT * FROM games WHERE game_id = ?', [gameId])
    if (!game) return res.status(404).json({ message: 'Game not found.' })
    if (!game.home_team_id || !game.away_team_id) return res.status(400).json({ message: 'Both teams must be determined before advancing this game.' })
    if (game.home_score == null || game.away_score == null) return res.status(400).json({ message: 'Scores not set.' })
    if (game.home_score === game.away_score) return res.status(400).json({ message: 'Tie scores — cannot determine winner.' })

    const winner = game.home_score > game.away_score ? game.home_team_id : game.away_team_id

    // update current game winner
    await db.query('UPDATE games SET winner_team_id = ?, status = ?, ended_at = COALESCE(ended_at, NOW()) WHERE game_id = ?', [winner, 'completed', gameId])

    if (game.next_game_id) {
      const [[nextGame]] = await db.query('SELECT * FROM games WHERE game_id = ?', [game.next_game_id])
      if (nextGame) {
        const placeAs = game.next_game_side === 'home' || game.next_game_side === 'away'
          ? `${game.next_game_side}_team_id`
          : (game.bracket_slot % 2 === 1) ? 'home_team_id' : 'away_team_id'
        await db.query(`UPDATE games SET ${placeAs} = ? WHERE game_id = ?`, [winner, nextGame.game_id])
        // if both teams are set on next game, set status scheduled
        const [[updatedNext]] = await db.query('SELECT home_team_id, away_team_id FROM games WHERE game_id = ?', [nextGame.game_id])
        if (updatedNext.home_team_id && updatedNext.away_team_id) {
          await db.query('UPDATE games SET status = ? WHERE game_id = ?', ['upcoming', nextGame.game_id])
        }
      }
    }

    // emit socket event to notify frontends of change
    try {
      // Prefer emitting games for the active (non-deleted) bracket if present
      let bracketRows = []
      try {
        const [[activeBracket]] = await db.query('SELECT * FROM brackets WHERE league_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1', [game.league_id])
        if (activeBracket && activeBracket.bracket_id) {
          const [rows] = await db.query(`
            SELECT g.*,
              ht.team_name AS home_team_name,
              at.team_name AS away_team_name
            FROM games g
            LEFT JOIN teams ht ON g.home_team_id = ht.team_id
            LEFT JOIN teams at ON g.away_team_id = at.team_id
            WHERE g.bracket_id = ?
            ORDER BY g.bracket_round ASC, g.bracket_slot ASC
          `, [activeBracket.bracket_id])
          bracketRows = rows
        }
      } catch (e) { bracketRows = [] }
      if (!bracketRows.length) {
        const [rows] = await db.query(`
          SELECT g.*,
            ht.team_name AS home_team_name,
            at.team_name AS away_team_name
          FROM games g
          LEFT JOIN teams ht ON g.home_team_id = ht.team_id
          LEFT JOIN teams at ON g.away_team_id = at.team_id
          WHERE g.league_id = ? AND g.bracket_round IS NOT NULL
          ORDER BY g.bracket_round ASC, g.bracket_slot ASC
        `, [game.league_id])
        bracketRows = rows
      }
      const io = req.app?.get('io')
      if (io) io.emit('bracketUpdated', { league_id: game.league_id, games: bracketRows })
    } catch (e) { console.warn('Failed to emit bracketUpdated on advance', e) }

    res.json({ message: 'Winner set and advanced.', winner_team_id: winner })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to advance winner.' })
  }
})

// DELETE /api/bracket/:league_id/purge — admin: permanently delete the active tournament and games
router.delete('/:league_id/purge', authMiddleware, adminOnly, async (req, res) => {
  const leagueId = Number(req.params.league_id)
  if (!Number.isSafeInteger(leagueId) || leagueId < 1) {
    return res.status(400).json({ message: 'Invalid league ID.' })
  }

  let conn
  try {
    conn = await db.getConnection()
    await conn.beginTransaction()
    let activeBracket = null
    let bracketTableAvailable = true
    try {
      [[activeBracket]] = await conn.query(
        'SELECT * FROM brackets WHERE league_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE',
        [leagueId]
      )
    } catch (err) {
      if (err.code !== 'ER_NO_SUCH_TABLE') throw err
      bracketTableAvailable = false
    }

    let deletedGames = 0
    let bracketId = null
    if (activeBracket) {
      bracketId = Number(activeBracket.bracket_id)
      deletedGames = await permanentlyDeleteBracket(conn, activeBracket, req.user?.id)
    } else if (!bracketTableAvailable) {
      const [legacyGames] = await conn.query(
        'SELECT game_id FROM games WHERE league_id = ? AND bracket_round IS NOT NULL FOR UPDATE',
        [leagueId]
      )
      deletedGames = await deleteGamesByIds(conn, legacyGames.map((game) => game.game_id))
    } else {
      await conn.rollback()
      return res.status(404).json({ message: 'No active tournament was found to purge.' })
    }

    await conn.commit()

    const io = req.app?.get('io')
    io?.emit('bracketUpdated', { league_id: leagueId, games: [] })
    io?.emit('scheduleUpdated', { action: 'tournament_purged', bracketId, leagueId })
    res.json({
      message: `Tournament and ${deletedGames} associated game(s) permanently deleted.`,
      bracket_id: bracketId,
      deleted: deletedGames,
    })
  } catch (err) {
    console.error(err)
    if (conn) await conn.rollback()
    res.status(500).json({ message: 'Failed to purge bracket.' })
  } finally {
    conn?.release()
  }
})

// DELETE /api/bracket/:league_id/history/:bracket_id — permanently purge an archived tournament and its games
router.delete('/:league_id/history/:bracket_id', authMiddleware, adminOnly, async (req, res) => {
  const leagueId = Number(req.params.league_id)
  const bracketId = Number(req.params.bracket_id)
  if (!Number.isSafeInteger(leagueId) || leagueId < 1 ||
      !Number.isSafeInteger(bracketId) || bracketId < 1) {
    return res.status(400).json({ message: 'Invalid league or tournament ID.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[bracket]] = await connection.query(`
      SELECT bracket_id, league_id
      FROM brackets
      WHERE bracket_id = ? AND league_id = ? AND deleted_at IS NOT NULL
      FOR UPDATE
    `, [bracketId, leagueId])
    if (!bracket) {
      await connection.rollback()
      return res.status(404).json({ message: 'Archived tournament not found.' })
    }

    const deletedGames = await permanentlyDeleteBracket(connection, bracket, req.user?.id)
    await connection.commit()
    req.app.get('io')?.emit('scheduleUpdated', { action: 'tournament_purged', bracketId, leagueId })
    res.json({
      message: `Archived tournament and ${deletedGames} associated game(s) permanently deleted.`,
      bracket_id: bracketId,
      deleted: deletedGames,
    })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Bracket] failed to purge archived tournament', err)
    res.status(500).json({ message: 'Failed to purge archived tournament.' })
  } finally {
    connection?.release()
  }
})

// POST /api/bracket/restore/:bracket_id — admin: restore a soft-deleted bracket
router.post('/restore/:bracket_id', authMiddleware, adminOnly, async (req, res) => {
  const bracketId = req.params.bracket_id
  try {
    // ensure bracket exists
    const [[bracket]] = await db.query('SELECT * FROM brackets WHERE bracket_id = ?', [bracketId])
    if (!bracket) return res.status(404).json({ message: 'Bracket not found.' })
    if (bracket.deleted_at === null) return res.status(400).json({ message: 'Bracket is already active.' })

    await db.query('UPDATE brackets SET deleted_at = NULL WHERE bracket_id = ?', [bracketId])
    try { await db.query('INSERT INTO bracket_audit (bracket_id, league_id, action, user_id, note) VALUES (?, ?, ?, ?, ?)', [bracketId, bracket.league_id, 'restore', req.user?.id || null, 'Restored via API']) } catch (e) {}

    // fetch games for this bracket and emit update
    const [rows] = await db.query(`
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name
      FROM games g
      LEFT JOIN teams ht ON g.home_team_id = ht.team_id
      LEFT JOIN teams at ON g.away_team_id = at.team_id
      WHERE g.bracket_id = ?
      ORDER BY g.bracket_round ASC, g.bracket_slot ASC
    `, [bracketId])
    try { const io = req.app?.get('io'); if (io) io.emit('bracketUpdated', { league_id: bracket.league_id, games: rows }) } catch (e) {}

    res.json({ message: 'Bracket restored.', bracket_id: bracketId })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to restore bracket.' })
  }
})

module.exports = router


