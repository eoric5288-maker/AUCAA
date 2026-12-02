const router = require('express').Router()
const multer = require('multer')
const db = require('../config/db')
const fs = require('fs')
const path = require('path')
const { authMiddleware, adminOnly, rolesOnly } = require('../middleware/auth')
const singleFileUpload = require('../middleware/singleFileUpload')
const { sendAccountApprovedEmail, sendAccountRejectedEmail, sendAnnouncementEmail } = require('../config/mailer')
const { URL } = require('url')
const { parseLocalDateTime } = require('../services/scheduleDateTime')
const {
  MIN_TEAM_ROSTER_SIZE,
  findActiveLeagueForTeams,
  findActiveLeagueForPlayer,
  getTeamsBelowMinimum,
  formatRosterMinimumError,
} = require('../services/teamRosterRules')
const { canApplyPlayerStatEvent, getPlayerStatEventDelta } = require('../services/playerStatEvents')
const {
  canSubstitutePlayer,
  MAX_PERSONAL_FOULS,
  normalizeStartingLineup,
} = require('../services/gameLineups')
const { deleteGameRecord } = require('../services/gameDeletion')

const isValidUrl = (value) => {
  if (!value) return true
  try {
    const url = new URL(value.trim())
    return ['http:', 'https:'].includes(url.protocol)
  } catch (_) {
    return false
  }
}

async function saveGameLineup(connection, game, lineup, isStarter) {
  const allPlayerIds = [...lineup.home, ...lineup.away]
  const placeholders = allPlayerIds.map(() => '?').join(', ')
  const [players] = await connection.query(`
    SELECT p.player_id, p.team_id, p.verification_status, COALESCE(ps.fouls, 0) AS fouls
    FROM players p
    LEFT JOIN player_stats ps ON ps.player_id = p.player_id AND ps.game_id = ?
    WHERE p.player_id IN (${placeholders})
    FOR UPDATE
  `, [game.game_id, ...allPlayerIds])
  const playersById = new Map(players.map((player) => [Number(player.player_id), player]))
  if (playersById.size !== allPlayerIds.length) return 'One or more selected players no longer exist.'

  for (const [ids, teamId] of [
    [lineup.home, Number(game.home_team_id)],
    [lineup.away, Number(game.away_team_id)],
  ]) {
    for (const playerId of ids) {
      const player = playersById.get(playerId)
      if (Number(player.team_id) !== teamId || player.verification_status !== 'verified') {
        return 'Each lineup must contain five verified players from the correct team.'
      }
      if (Number(player.fouls) >= MAX_PERSONAL_FOULS) {
        return 'A player with six personal fouls cannot be placed in the lineup.'
      }
    }
  }

  const [[existingLineup]] = await connection.query(
    'SELECT COUNT(*) AS player_count FROM game_lineups WHERE game_id = ?',
    [game.game_id]
  )
  if (Number(existingLineup.player_count) > 0) return 'A lineup has already been saved for this game.'

  for (const playerId of allPlayerIds) {
    await connection.query(
      'INSERT INTO game_lineups (game_id, player_id, is_starter, is_active) VALUES (?, ?, ?, 1)',
      [game.game_id, playerId, isStarter ? 1 : 0]
    )
    const [statsRows] = await connection.query(
      'SELECT stat_id FROM player_stats WHERE game_id = ? AND player_id = ? FOR UPDATE',
      [game.game_id, playerId]
    )
    if (statsRows.length) {
      await connection.query(
        'UPDATE player_stats SET played = 1 WHERE game_id = ? AND player_id = ?',
        [game.game_id, playerId]
      )
    } else {
      await connection.query(
        'INSERT INTO player_stats (game_id, player_id, played) VALUES (?, ?, 1)',
        [game.game_id, playerId]
      )
    }
  }
  return null
}

async function readGameLineup(queryable, gameId) {
  const [[game]] = await queryable.query(
    'SELECT home_team_id, away_team_id FROM games WHERE game_id = ?',
    [gameId]
  )
  if (!game) return null
  const [players] = await queryable.query(`
    SELECT gl.player_id, p.team_id, gl.is_starter, gl.is_active,
           COALESCE(ps.fouls, 0) AS fouls
    FROM game_lineups gl
    JOIN players p ON p.player_id = gl.player_id
    LEFT JOIN player_stats ps ON ps.game_id = gl.game_id AND ps.player_id = gl.player_id
    WHERE gl.game_id = ?
    ORDER BY p.team_id, p.jersey_number, p.name
  `, [gameId])
  const homeTeamId = Number(game.home_team_id)
  const awayTeamId = Number(game.away_team_id)
  return {
    game_id: Number(gameId),
    initialized: players.length > 0,
    home_player_ids: players.filter((player) =>
      Number(player.team_id) === homeTeamId && Number(player.is_active) === 1
    ).map((player) => Number(player.player_id)),
    away_player_ids: players.filter((player) =>
      Number(player.team_id) === awayTeamId && Number(player.is_active) === 1
    ).map((player) => Number(player.player_id)),
    players: players.map((player) => ({
      player_id: Number(player.player_id),
      team_id: Number(player.team_id),
      is_starter: Number(player.is_starter) === 1,
      is_active: Number(player.is_active) === 1,
      fouls: Number(player.fouls),
    })),
  }
}

function emitGameLineup(io, lineup) {
  if (lineup) io?.emit('lineupUpdated', lineup)
}

// Ensure highlight uploads directory exists
const highlightUploadsDir = path.join(__dirname, '../uploads/highlights')
if (!fs.existsSync(highlightUploadsDir)) {
  fs.mkdirSync(highlightUploadsDir, { recursive: true })
}

const highlightStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, highlightUploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname)
    cb(null, `highlight_${Date.now()}${ext}`)
  }
})

const highlightUpload = multer({
  storage: highlightStorage,
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|webp/
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase())
    const mimetype = allowedTypes.test(file.mimetype)
    if (extname && mimetype) return cb(null, true)
    const error = new Error('Only image files are allowed (jpeg, jpg, png, webp)')
    error.code = 'INVALID_IMAGE_TYPE'
    cb(error)
  },
  limits: { fileSize: 5 * 1024 * 1024 }
})
const handleHighlightUpload = singleFileUpload(highlightUpload, 'image', 'Highlight image')

// All admin routes require auth + admin/league_manager role
router.use(authMiddleware, adminOnly)

async function syncPlayerUserStatuses() {
  await db.query(`
    UPDATE users u
    JOIN players p ON p.user_id = u.id
    SET u.status = CASE
      WHEN p.verification_status = 'verified' THEN 'approved'
      WHEN p.verification_status = 'pending' THEN 'pending'
      WHEN p.verification_status = 'rejected' THEN 'rejected'
      ELSE u.status
    END
    WHERE u.role = 'player'
  `)
}

// ── DASHBOARD STATS ─────────────────────────────────────────
router.get('/dashboard', async (req, res) => {
  try {
    await syncPlayerUserStatuses()
    const [[users]]    = await db.query("SELECT COUNT(*) AS count FROM users WHERE status = 'approved'")
    const [[teams]]    = await db.query('SELECT COUNT(*) AS count FROM teams')
    const [[players]]  = await db.query("SELECT COUNT(*) AS count FROM players WHERE verification_status = 'verified'")
    const [[games]]    = await db.query(`
      SELECT COUNT(*) AS count
      FROM games g
    JOIN teams ht ON g.home_team_id = ht.team_id
    JOIN teams at ON g.away_team_id = at.team_id
    `)
    const [[live]]      = await db.query(`
      SELECT COUNT(*) AS count
      FROM games g
      JOIN teams ht ON g.home_team_id = ht.team_id
      JOIN teams at ON g.away_team_id = at.team_id
      WHERE g.status = 'live'
    `)
    const pendingQuery = req.user?.role === 'league_manager'
      ? [
          `SELECT COUNT(*) AS count
           FROM users
           WHERE status = 'pending' AND role = 'coach' AND parent_user_id = ?`,
          [req.user.id]
        ]
      : [
          `SELECT COUNT(*) AS count
           FROM users u
           LEFT JOIN players p ON p.user_id = u.id
           WHERE u.status = 'pending'
             AND ((u.role = 'player' AND p.player_id IS NOT NULL)
               OR u.role IN ('coach', 'league_manager'))`,
          []
        ]
    const [[pending]] = await db.query(...pendingQuery)
    const [[regcodes]] = await db.query('SELECT COUNT(*) AS count FROM reg_codes WHERE used = 0')

    res.json({
      total_users:    users.count,
      total_teams:    teams.count,
      total_players:  players.count,
      total_games:    games.count,
      live_games:     live.count,
      pending_users:  pending.count,
      active_codes:   regcodes.count
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to fetch dashboard stats.' })
  }
})

// ── USER MANAGEMENT ──────────────────────────────────────────
// GET all verified users (pending accounts remain in Verification)
router.get('/users', rolesOnly('admin'), async (req, res) => {
  try {
    await syncPlayerUserStatuses()
    const [rows] = await db.query(`
      SELECT u.id, u.username, u.email, u.role, u.status, u.created_at
      FROM users u
      WHERE u.status IN ('approved', 'rejected')
      ORDER BY u.created_at DESC
    `)
    res.json(rows)
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch users.' })
  }
})

// PATCH update user status (activate/suspend)
router.patch('/users/:id/status', rolesOnly('admin'), async (req, res) => {
  const { status } = req.body
  if (!['approved', 'pending', 'rejected'].includes(status))
    return res.status(400).json({ message: 'Invalid status.' })
  try {
    await db.query('UPDATE users SET status = ? WHERE id = ?', [status, req.params.id])
    res.json({ message: `User status updated to ${status}.` })
  } catch (err) {
    res.status(500).json({ message: 'Failed to update user status.' })
  }
})

// PATCH update user role
router.patch('/users/:id/role', rolesOnly('admin'), async (req, res) => {
  const { role } = req.body
  if (!['admin', 'league_manager', 'coach', 'player'].includes(role))
    return res.status(400).json({ message: 'Invalid role.' })
  try {
    await db.query('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id])
    res.json({ message: `User role updated to ${role}.` })
  } catch (err) {
    res.status(500).json({ message: 'Failed to update user role.' })
  }
})

// DELETE user
router.delete('/users/:id', rolesOnly('admin'), async (req, res) => {
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [[activeTeamPlayer]] = await connection.query(`
      SELECT p.player_id
      FROM players p
      JOIN teams t ON t.team_id = p.team_id
      JOIN leagues l ON l.league_id = t.league_id
      WHERE p.user_id = ? AND l.status = 'active'
      LIMIT 1
    `, [req.params.id])
    if (activeTeamPlayer) {
      await connection.rollback()
      return res.status(409).json({ message: 'A player registered to an active league cannot be removed.' })
    }

    await connection.query('UPDATE teams SET coach_id = NULL WHERE coach_id = ?', [req.params.id])
    await connection.query('UPDATE announcements SET author_id = NULL WHERE author_id = ?', [req.params.id])
    await connection.query('DELETE FROM players WHERE user_id = ?', [req.params.id])
    const [result] = await connection.query('DELETE FROM users WHERE id = ?', [req.params.id])
    if (result.affectedRows === 0) {
      await connection.rollback()
      return res.status(404).json({ message: 'User not found.' })
    }
    await connection.commit()
    req.app.get('io')?.emit('verificationUpdated', { action: 'deleted', user_id: Number(req.params.id) })
    res.json({ message: 'User deleted.' })
  } catch (err) {
    await connection.rollback()
    console.error('Delete user error:', err)
    res.status(500).json({ message: 'Failed to delete user.' })
  } finally {
    connection.release()
  }
})

// ── ACCOUNT VERIFICATION ─────────────────────────────────────
// GET player registrations and coach account registrations awaiting review.
router.get('/verifications', async (req, res) => {
  try {
    const isLeagueManager = req.user?.role === 'league_manager'
    const playerScope = isLeagueManager
      ? 'WHERE 1 = 0'
      : ''
    const accountScope = isLeagueManager
      ? 'AND u.parent_user_id = ? AND u.role = \'coach\''
      : ''
    const queryParams = isLeagueManager ? [req.user.id] : []
    const [rows] = await db.query(`
      SELECT 'player' AS verification_type, p.player_id AS verification_id,
        p.user_id, u.username, u.email, u.role,
        p.name, p.jersey_number, p.position,
               p.verification_status, p.verified_at, p.student_id, p.created_at,
               p.date_of_birth, p.height, p.weight, p.barangay, p.profile_picture,
                 t.team_name, parent_user.id AS parent_user_id,
                 (SELECT pt.team_name FROM teams pt
                  WHERE pt.coach_id = parent_user.id
                  ORDER BY pt.created_at ASC, pt.team_id ASC LIMIT 1) AS parent_team_name
      FROM players p
      LEFT JOIN users u ON p.user_id = u.id
      LEFT JOIN teams t ON p.team_id = t.team_id
       LEFT JOIN users parent_user ON parent_user.id = u.parent_user_id
       ${playerScope}
      UNION ALL
      SELECT 'account' AS verification_type, u.id AS verification_id,
        u.id AS user_id, u.username, u.email, u.role,
        u.username AS name, NULL, NULL,
        CASE u.status WHEN 'approved' THEN 'verified' WHEN 'rejected' THEN 'rejected' ELSE 'pending' END,
        NULL, NULL, u.created_at, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
      FROM users u
      WHERE u.role IN ('coach', 'league_manager')
        ${accountScope}
      ORDER BY FIELD(verification_status, 'pending', 'verified', 'rejected'), created_at DESC
    `, queryParams)
    res.json(rows)
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch verifications.' })
  }
})

// PATCH verify or reject a player or account
router.patch('/verifications/:id', async (req, res) => {
  const { status, verification_type = 'player' } = req.body
  if (!['verified', 'rejected', 'pending'].includes(status))
    return res.status(400).json({ message: 'Invalid status.' })
  try {
    if (!['player', 'account'].includes(verification_type))
      return res.status(400).json({ message: 'Invalid verification type.' })

    if (verification_type === 'account') {
      const [[targetAccount]] = await db.query('SELECT role FROM users WHERE id = ?', [req.params.id])
      if (!targetAccount) return res.status(404).json({ message: 'Account not found.' })
      if (targetAccount.role === 'league_manager' && req.user?.role !== 'admin') {
        return res.status(403).json({ message: 'Only admins can verify League Manager accounts.' })
      }
      const accountStatus = status === 'verified' ? 'approved' : status === 'rejected' ? 'rejected' : 'pending'
      await db.query('UPDATE users SET status = ? WHERE id = ?', [accountStatus, req.params.id])
      let approvalEmailSent = false
      let rejectionEmailSent = false
      if (status === 'verified') {
        const [[account]] = await db.query('SELECT email, username FROM users WHERE id = ?', [req.params.id])
        if (account?.email) {
          try {
            const result = await sendAccountApprovedEmail(account.email, account.username)
            approvalEmailSent = result.sent === true
          } catch (error) {
            console.error('[Account Approval Email]', error.message || error)
          }
        }
      } else if (status === 'rejected') {
        const [[account]] = await db.query('SELECT email, username FROM users WHERE id = ?', [req.params.id])
        if (account?.email) {
          try {
            const result = await sendAccountRejectedEmail(account.email, account.username)
            rejectionEmailSent = result.sent === true
          } catch (error) {
            console.error('[Account Rejection Email]', error.message || error)
          }
        }
      }
      req.app.get('io')?.emit('verificationUpdated', { action: status, verification_type })
      return res.json({
        message: `Account ${status}.`,
        approval_email_sent: status === 'verified' ? approvalEmailSent : null,
        rejection_email_sent: status === 'rejected' ? rejectionEmailSent : null
      })
    }

    const playerStatus = status === 'verified' ? 'approved' : status === 'rejected' ? 'rejected' : 'pending'
    let assignedTeamId = null

    if (status === 'verified') {
      const [parentTeams] = await db.query(`
        SELECT t.team_id
        FROM players p
        JOIN users player_user ON player_user.id = p.user_id
        JOIN teams t ON t.coach_id = player_user.parent_user_id
        WHERE p.player_id = ?
        ORDER BY t.created_at ASC, t.team_id ASC
      `, [req.params.id])

      // Auto-assign only when the parent coach has exactly one team.
      if (parentTeams.length === 1) assignedTeamId = parentTeams[0].team_id
    }

    const [[currentPlayer]] = await db.query(
      'SELECT team_id, verification_status FROM players WHERE player_id = ?',
      [req.params.id]
    )
    if (!currentPlayer) return res.status(404).json({ message: 'Player not found.' })
    const activeLeague = await findActiveLeagueForTeams(db, [currentPlayer.team_id, assignedTeamId])
    const rosterWillChange =
      currentPlayer.verification_status !== status ||
      String(currentPlayer.team_id || '') !== String(assignedTeamId || '')
    if (activeLeague && rosterWillChange) {
      return res.status(409).json({ message: 'Players assigned to an active league cannot be removed or reassigned.' })
    }

    if (status === 'verified') {
      await db.query('UPDATE players SET verification_status = ?, team_id = ?, verified_at = NOW() WHERE player_id = ?', [status, assignedTeamId, req.params.id])
    } else {
      await db.query('UPDATE players SET verification_status = ?, team_id = NULL, verified_at = NULL WHERE player_id = ?', [status, req.params.id])
    }

    await db.query(
      'UPDATE users SET status = ? WHERE id = (SELECT user_id FROM players WHERE player_id = ?)',
      [playerStatus, req.params.id]
    )

    if (status === 'verified' || status === 'rejected') {
      const [[playerAccount]] = await db.query(`
        SELECT u.email, u.username
        FROM players p
        JOIN users u ON u.id = p.user_id
        WHERE p.player_id = ?
      `, [req.params.id])
      let approvalEmailSent = false
      let rejectionEmailSent = false
      if (playerAccount?.email) {
        try {
          if (status === 'verified') {
            const result = await sendAccountApprovedEmail(playerAccount.email, playerAccount.username)
            approvalEmailSent = result.sent === true
          } else {
            const result = await sendAccountRejectedEmail(playerAccount.email, playerAccount.username)
            rejectionEmailSent = result.sent === true
          }
        } catch (error) {
          console.error(`[Player ${status} Email]`, error.message || error)
        }
      }
      req.app.get('io')?.emit('verificationUpdated', { action: status, verification_type })
      if (status === 'rejected') {
        return res.json({ message: 'Player rejected.', rejection_email_sent: rejectionEmailSent })
      }
        return res.json({
          message: assignedTeamId
            ? 'Player verified and assigned to the coach\'s team.'
            : 'Player verified. Assign a team from team management.',
          approval_email_sent: approvalEmailSent
        })
    }

    req.app.get('io')?.emit('verificationUpdated', { action: status, verification_type })
    res.json({ message: `Player ${status}${status === 'verified' ? ' and assigned to team.' : '.'}` })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to update verification.' })
  }
})

// DELETE player registration record (admin only)
router.delete('/players/:id', async (req, res) => {
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [players] = await connection.query('SELECT user_id FROM players WHERE player_id = ?', [req.params.id])
    if (players.length === 0) {
      await connection.rollback()
      return res.status(404).json({ message: 'Player record not found.' })
    }
    const activeLeague = await findActiveLeagueForPlayer(connection, req.params.id)
    if (activeLeague) {
      await connection.rollback()
      return res.status(409).json({ message: 'Players on an active league roster cannot be removed.' })
    }

    const userId = players[0].user_id
    await connection.query('DELETE FROM players WHERE player_id = ?', [req.params.id])
    if (userId) {
      await connection.query('DELETE FROM users WHERE id = ? AND role = \'player\'', [userId])
    }
    await connection.commit()
    req.app.get('io')?.emit('verificationUpdated', { action: 'deleted', player_id: Number(req.params.id), user_id: userId })
    res.json({ message: 'Player account and record deleted.' })
  } catch (err) {
    await connection.rollback()
    console.error(err)
    res.status(500).json({ message: 'Failed to delete player.' })
  } finally {
    connection.release()
  }
})

// PATCH update player bio/details (admin only)
router.patch('/players/:id', async (req, res) => {
  try {
    const allowed = ['name', 'student_id', 'date_of_birth', 'height', 'weight', 'barangay', 'jersey_number', 'position', 'team_id', 'verification_status']
    const fields = []
    const values = []
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        fields.push(`${key} = ?`)
        values.push(req.body[key])
      }
    }

    if (Object.prototype.hasOwnProperty.call(req.body, 'verification_status')) {
      if (req.body.verification_status === 'verified') {
        fields.push('verified_at = ?')
        values.push(new Date())
      } else {
        fields.push('verified_at = ?')
        values.push(null)
      }
    }

    if (fields.length === 0) return res.status(400).json({ message: 'No valid fields to update.' })

    const [[currentPlayer]] = await db.query(
      'SELECT team_id, verification_status FROM players WHERE player_id = ?',
      [req.params.id]
    )
    if (!currentPlayer) return res.status(404).json({ message: 'Player not found.' })
    const newTeamId = Object.prototype.hasOwnProperty.call(req.body, 'team_id')
      ? req.body.team_id
      : currentPlayer.team_id
    const newVerificationStatus = req.body.verification_status || currentPlayer.verification_status
    const rosterWillChange =
      String(currentPlayer.team_id || '') !== String(newTeamId || '') ||
      currentPlayer.verification_status !== newVerificationStatus
    if (rosterWillChange) {
      const activeLeague = await findActiveLeagueForTeams(db, [currentPlayer.team_id, newTeamId])
      if (activeLeague) {
        return res.status(409).json({ message: 'Players on an active league roster cannot be removed, reassigned, or deactivated.' })
      }
    }

    values.push(req.params.id)
    const sql = `UPDATE players SET ${fields.join(', ')} WHERE player_id = ?`
    await db.query(sql, values)

    // Return the updated player
    const [rows] = await db.query('SELECT * FROM players WHERE player_id = ?', [req.params.id])
    res.json(rows[0])
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to update player.' })
  }
})

// ── REGISTRATION CODES ───────────────────────────────────────
router.get('/managed-coaches', async (req, res) => {
  if (req.user?.role !== 'league_manager') {
    return res.status(403).json({ message: 'League manager access required.' })
  }

  try {
    const [rows] = await db.query(`
      SELECT u.id, u.username, u.email, u.status, u.created_at,
             GROUP_CONCAT(DISTINCT t.team_name ORDER BY t.team_name SEPARATOR ', ') AS team_names
      FROM users u
      LEFT JOIN teams t ON t.coach_id = u.id
      WHERE u.role = 'coach' AND u.parent_user_id = ?
      GROUP BY u.id, u.username, u.email, u.status, u.created_at
      ORDER BY u.created_at DESC
    `, [req.user.id])
    res.json(rows)
  } catch (err) {
    console.error('[Admin] failed to fetch managed coaches:', err)
    res.status(500).json({ message: 'Failed to fetch managed coaches.' })
  }
})

// GET all reg codes
router.get('/regcodes', async (req, res) => {
  try {
    const filter = req.user.role === 'admin' ? '' : 'WHERE parent_user_id = ?'
    const params = req.user.role === 'admin' ? [] : [req.user.id]
    const [rows] = await db.query(
      `SELECT * FROM reg_codes ${filter} ORDER BY created_at DESC`,
      params
    )
    res.json(rows)
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch reg codes.' })
  }
})

// POST create new reg code
router.post('/regcodes', async (req, res) => {
  const { code, role } = req.body
  if (!code || !role) return res.status(400).json({ message: 'Code and role are required.' })
  if (!['admin', 'league_manager', 'coach', 'player', 'fan'].includes(role))
    return res.status(400).json({ message: 'Invalid role.' })
  if (req.user.role === 'league_manager' && role !== 'coach')
    return res.status(403).json({ message: 'League managers can only create coach codes.' })
  if (req.user.role === 'coach' && role !== 'player')
    return res.status(403).json({ message: 'Coaches can only create player codes.' })
  try {
    const parentUserId = ['league_manager', 'coach'].includes(req.user.role) ? req.user.id : null
    await db.query('INSERT INTO reg_codes (code, role, parent_user_id) VALUES (?, ?, ?)', [code, role, parentUserId])
    res.status(201).json({ message: 'Registration code created.' })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ message: 'Code already exists.' })
    res.status(500).json({ message: 'Failed to create reg code.' })
  }
})

// DELETE reg code
router.delete('/regcodes/:id', async (req, res) => {
  try {
    const query = req.user.role === 'league_manager'
      ? 'DELETE FROM reg_codes WHERE id = ? AND parent_user_id = ?'
      : 'DELETE FROM reg_codes WHERE id = ?'
    const params = req.user.role === 'league_manager' ? [req.params.id, req.user.id] : [req.params.id]
    const [result] = await db.query(query, params)
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Reg code not found.' })
    res.json({ message: 'Reg code deleted.' })
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete reg code.' })
  }
})

// ── TEAMS MANAGEMENT ─────────────────────────────────────────
// GET active coaches available for team assignment
router.get('/coaches', async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT id, username, email FROM users WHERE role = 'coach' AND status = 'approved' ORDER BY username"
    )
    res.json(rows)
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch coaches.' })
  }
})

// GET all teams
router.get('/teams', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT t.*, coach.username AS coach_name,
             l.status AS league_status,
             COUNT(CASE WHEN p.verification_status = 'verified' THEN 1 END) AS player_count
      FROM teams t
      LEFT JOIN players p ON p.team_id = t.team_id
      LEFT JOIN users coach ON coach.id = t.coach_id
      LEFT JOIN leagues l ON l.league_id = t.league_id
      GROUP BY t.team_id, coach.username
      ORDER BY t.team_name
    `)
    res.json(rows)
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch teams.' })
  }
})

// POST create team
router.post('/teams', async (req, res) => {
  const { team_name, division, league_id, coach_id } = req.body
  if (!team_name) return res.status(400).json({ message: 'Team name is required.' })
  if (!league_id) return res.status(400).json({ message: 'League is required.' })
  try {
    const [[league]] = await db.query('SELECT league_id, status FROM leagues WHERE league_id = ?', [league_id])
    if (!league) return res.status(400).json({ message: 'Selected league does not exist.' })
    if (league.status === 'active') {
      return res.status(409).json({ message: 'Teams cannot be added after a league becomes active.' })
    }
    const coachId = coach_id ? Number(coach_id) : null
    if (coachId !== null) {
      if (!Number.isSafeInteger(coachId)) return res.status(400).json({ message: 'Invalid coach.' })
      const [[coach]] = await db.query(
        "SELECT id FROM users WHERE id = ? AND role = 'coach' AND status = 'approved'",
        [coachId]
      )
      if (!coach) return res.status(400).json({ message: 'Selected coach is not active.' })
    }
    const [result] = await db.query(
      'INSERT INTO teams (team_name, division, league_id, coach_id) VALUES (?, ?, ?, ?)',
      [team_name.trim(), division || 'Open', league_id, coachId]
    )
    res.status(201).json({
      message: `Team created. Register at least ${MIN_TEAM_ROSTER_SIZE} verified players before including it in the league.`,
      team_id: result.insertId
    })
  } catch (err) {
    console.error('[Team Create Error]', err.message, err.code)
    res.status(500).json({ message: 'Failed to create team.', error: err.message })
  }
})

// PATCH edit team
router.patch('/teams/:id', async (req, res) => {
  const { team_name, division, league_id, coach_id } = req.body
  if (!team_name) return res.status(400).json({ message: 'Team name is required.' })
  if (!league_id) return res.status(400).json({ message: 'League is required.' })
  try {
    const [[league]] = await db.query('SELECT league_id, status FROM leagues WHERE league_id = ?', [league_id])
    if (!league) return res.status(400).json({ message: 'Selected league does not exist.' })
    const [[team]] = await db.query('SELECT team_id, league_id FROM teams WHERE team_id = ?', [req.params.id])
    if (!team) return res.status(404).json({ message: 'Team not found.' })
    const currentLeagueIsActive = Boolean(await findActiveLeagueForTeams(db, [team.team_id]))
    if ((currentLeagueIsActive && String(team.league_id) !== String(league_id)) ||
        (league.status === 'active' && String(team.league_id) !== String(league_id))) {
      return res.status(409).json({ message: 'Team participation cannot be changed while either league is active.' })
    }
    if (coach_id === undefined) {
      await db.query(
        'UPDATE teams SET team_name = ?, division = ?, league_id = ? WHERE team_id = ?',
        [team_name.trim(), division || 'Open', league_id, req.params.id]
      )
    } else {
      const coachId = coach_id ? Number(coach_id) : null
      if (coachId !== null) {
        if (!Number.isSafeInteger(coachId)) return res.status(400).json({ message: 'Invalid coach.' })
        const [[coach]] = await db.query(
          "SELECT id FROM users WHERE id = ? AND role = 'coach' AND status = 'approved'",
          [coachId]
        )
        if (!coach) return res.status(400).json({ message: 'Selected coach is not active.' })
      }
      await db.query(
        'UPDATE teams SET team_name = ?, division = ?, league_id = ?, coach_id = ? WHERE team_id = ?',
        [team_name.trim(), division || 'Open', league_id, coachId, req.params.id]
      )
    }
    res.json({ message: 'Team updated.' })
  } catch (err) {
    res.status(500).json({ message: 'Failed to update team.' })
  }
})

// DELETE team
router.delete('/teams/:id', async (req, res) => {
  try {
    const activeLeague = await findActiveLeagueForTeams(db, [req.params.id])
    if (activeLeague) {
      return res.status(409).json({ message: 'Teams in an active league cannot be removed.' })
    }
    const [result] = await db.query('DELETE FROM teams WHERE team_id = ?', [req.params.id])
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Team not found.' })
    res.json({ message: 'Team deleted.' })
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete team.' })
  }
})

// ── GAMES MANAGEMENT ─────────────────────────────────────────
// GET all games
router.get('/games', async (req, res) => {
  const archived = req.query.archived
  if (archived !== undefined && archived !== 'true' && archived !== 'false') {
    return res.status(400).json({ message: 'archived must be true or false.' })
  }
  const archiveFilter = archived === 'true' ? 'IS NOT NULL' : 'IS NULL'
  try {
    const [rows] = await db.query(`
      SELECT g.*,
        l.name AS league_name,
        l.status AS league_status,
        b.bracket_id IS NOT NULL AND b.deleted_at IS NULL AS in_active_bracket,
        b.deleted_at AS bracket_deleted_at,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name
      FROM games g
      LEFT JOIN leagues l ON g.league_id = l.league_id
      LEFT JOIN brackets b ON b.bracket_id = g.bracket_id
      LEFT JOIN teams ht ON g.home_team_id = ht.team_id
      LEFT JOIN teams at ON g.away_team_id = at.team_id
      WHERE g.archived_at ${archiveFilter}
      ORDER BY g.scheduled_time DESC
    `)
    res.json(rows)
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch games.' })
  }
})

// GET canceled games awaiting post-game confirmation.
router.get('/games/canceled/pending', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT g.game_id, g.scheduled_time, g.current_quarter, g.bracket_id,
        l.name AS league_name,
        l.status AS league_status,
        b.bracket_id AS tournament_bracket_id,
        b.deleted_at AS bracket_deleted_at,
        b.bracket_id IS NOT NULL AND b.deleted_at IS NULL AS in_active_bracket,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name,
        c.home_score AS held_home_score,
        c.away_score AS held_away_score,
        c.canceled_at,
        (SELECT COUNT(*) FROM canceled_game_player_stats s WHERE s.game_id = g.game_id) AS held_player_count
      FROM game_cancellation_records c
      JOIN games g ON g.game_id = c.game_id
      LEFT JOIN leagues l ON g.league_id = l.league_id
      LEFT JOIN brackets b ON b.bracket_id = g.bracket_id
      JOIN teams ht ON g.home_team_id = ht.team_id
      JOIN teams at ON g.away_team_id = at.team_id
      WHERE c.confirmed_at IS NULL AND g.status = 'canceled'
      ORDER BY c.canceled_at DESC
    `)
    res.json(rows)
  } catch (err) {
    console.error('[Admin] failed to fetch canceled games awaiting confirmation', err)
    res.status(500).json({ message: 'Failed to fetch canceled games awaiting confirmation.' })
  }
})

// POST cancel an active pre-final-quarter game and hold its scores and player stats.
router.post('/games/:id/cancel', async (req, res) => {
  const gameId = Number(req.params.id)
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    return res.status(400).json({ message: 'Invalid game ID.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(
      'SELECT game_id, status, current_quarter, home_score, away_score FROM games WHERE game_id = ? FOR UPDATE',
      [gameId]
    )
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (!['live', 'halftime'].includes(game.status)) {
      await connection.rollback()
      return res.status(409).json({ message: 'Only an active game can be canceled.' })
    }
    const currentQuarter = Number(game.current_quarter || 1)
    if (currentQuarter < 1 || currentQuarter >= 4) {
      await connection.rollback()
      return res.status(409).json({ message: 'Only a game before the final quarter can be canceled this way.' })
    }

    await connection.query(`
      INSERT INTO game_cancellation_records
        (game_id, home_score, away_score, current_quarter, canceled_by)
      VALUES (?, ?, ?, ?, ?)
    `, [gameId, Number(game.home_score || 0), Number(game.away_score || 0), currentQuarter, req.user.id])
    await connection.query(`
      INSERT INTO canceled_game_player_stats
        (game_id, player_id, points,
         field_goals_made, field_goals_attempted,
         three_pointers_made, three_pointers_attempted,
         free_throws_made, free_throws_attempted,
         played, offensive_rebounds, defensive_rebounds,
         rebounds, assists, steals, blocks, turnovers, fouls)
      SELECT game_id, player_id,
        SUM(COALESCE(points, 0)),
        SUM(COALESCE(field_goals_made, 0)),
        SUM(COALESCE(field_goals_attempted, 0)),
        SUM(COALESCE(three_pointers_made, 0)),
        SUM(COALESCE(three_pointers_attempted, 0)),
        SUM(COALESCE(free_throws_made, 0)),
        SUM(COALESCE(free_throws_attempted, 0)),
        MAX(COALESCE(played, 0)),
        SUM(COALESCE(offensive_rebounds, 0)),
        SUM(COALESCE(defensive_rebounds, 0)),
        SUM(COALESCE(rebounds, 0)),
        SUM(COALESCE(assists, 0)),
        SUM(COALESCE(steals, 0)),
        SUM(COALESCE(blocks, 0)),
        SUM(COALESCE(turnovers, 0)),
        SUM(COALESCE(fouls, 0))
      FROM player_stats
      WHERE game_id = ?
      GROUP BY game_id, player_id
    `, [gameId])
    await connection.query('DELETE FROM player_stats WHERE game_id = ?', [gameId])
    await connection.query(
      "UPDATE games SET status = 'canceled', home_score = 0, away_score = 0 WHERE game_id = ?",
      [gameId]
    )
    await connection.commit()

    const payload = {
      action: 'status_changed',
      gameId,
      status: 'canceled',
      homeScore: 0,
      awayScore: 0,
      currentQuarter,
    }
    req.app.get('io')?.to(`game_${gameId}`).emit('statusUpdate', payload)
    req.app.get('io')?.emit('scheduleUpdated', payload)
    res.json({ message: 'Game canceled. Its scores and player stats are held for post-game confirmation.' })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] failed to cancel and hold game data', err)
    res.status(500).json({ message: 'Failed to cancel game.' })
  } finally {
    connection?.release()
  }
})

// POST confirm and record the held scores and player stats for a canceled game.
router.post('/games/:id/confirm-cancellation', async (req, res) => {
  const gameId = Number(req.params.id)
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    return res.status(400).json({ message: 'Invalid game ID.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(
      "SELECT game_id, status FROM games WHERE game_id = ? FOR UPDATE",
      [gameId]
    )
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (game.status !== 'canceled') {
      await connection.rollback()
      return res.status(409).json({ message: 'Only a canceled game can have its held data confirmed.' })
    }

    const [[record]] = await connection.query(
      'SELECT home_score, away_score, confirmed_at FROM game_cancellation_records WHERE game_id = ? FOR UPDATE',
      [gameId]
    )
    if (!record) {
      await connection.rollback()
      return res.status(404).json({ message: 'No held game data was found.' })
    }
    if (record.confirmed_at) {
      await connection.rollback()
      return res.status(409).json({ message: 'Held game data has already been confirmed.' })
    }

    await connection.query('DELETE FROM player_stats WHERE game_id = ?', [gameId])
    await connection.query(`
      INSERT INTO player_stats
        (game_id, player_id, points,
         field_goals_made, field_goals_attempted,
         three_pointers_made, three_pointers_attempted,
         free_throws_made, free_throws_attempted,
         played, offensive_rebounds, defensive_rebounds,
         rebounds, assists, steals, blocks, turnovers, fouls)
      SELECT game_id, player_id, points,
             field_goals_made, field_goals_attempted,
             three_pointers_made, three_pointers_attempted,
             free_throws_made, free_throws_attempted,
             played,
             offensive_rebounds, defensive_rebounds,
             rebounds, assists, steals, blocks, turnovers, fouls
      FROM canceled_game_player_stats
      WHERE game_id = ?
    `, [gameId])
    await connection.query(
      "UPDATE games SET home_score = ?, away_score = ?, status = 'canceled' WHERE game_id = ?",
      [Number(record.home_score), Number(record.away_score), gameId]
    )
    await connection.query(
      'UPDATE game_cancellation_records SET confirmed_by = ?, confirmed_at = NOW() WHERE game_id = ?',
      [req.user.id, gameId]
    )
    await connection.commit()

    const payload = {
      action: 'cancellation_confirmed',
      gameId,
      status: 'canceled',
      homeScore: Number(record.home_score),
      awayScore: Number(record.away_score),
    }
    req.app.get('io')?.to(`game_${gameId}`).emit('statusUpdate', payload)
    req.app.get('io')?.emit('scheduleUpdated', payload)
    res.json({ message: 'Held game scores and player stats have been recorded.' })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] failed to confirm held game data', err)
    res.status(500).json({ message: 'Failed to confirm held game data.' })
  } finally {
    connection?.release()
  }
})

// DELETE a canceled game whose held results have not been confirmed.
router.delete('/games/:id/discard-cancellation', async (req, res) => {
  const gameId = Number(req.params.id)
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    return res.status(400).json({ message: 'Invalid game ID.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(
      `SELECT g.game_id, g.status, g.league_id, g.bracket_id,
              b.bracket_id AS tournament_bracket_id, b.deleted_at AS bracket_deleted_at,
              l.status AS league_status
       FROM games g
       LEFT JOIN brackets b ON b.bracket_id = g.bracket_id
       LEFT JOIN leagues l ON l.league_id = g.league_id
       WHERE g.game_id = ?
       FOR UPDATE`,
      [gameId]
    )
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (game.status !== 'canceled') {
      await connection.rollback()
      return res.status(409).json({ message: 'Only a canceled game can be discarded this way.' })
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

    const [[record]] = await connection.query(
      'SELECT confirmed_at FROM game_cancellation_records WHERE game_id = ? FOR UPDATE',
      [gameId]
    )
    if (!record) {
      await connection.rollback()
      return res.status(404).json({ message: 'No held game record was found.' })
    }
    if (record.confirmed_at) {
      await connection.rollback()
      return res.status(409).json({ message: 'A confirmed game record cannot be discarded.' })
    }

    await deleteGameRecord(connection, gameId)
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

    req.app.get('io')?.emit('scheduleUpdated', { action: 'deleted', gameId })
    if (bracketGames) {
      req.app.get('io')?.emit('bracketUpdated', { league_id: game.league_id, games: bracketGames })
    }
    res.json({ message: 'Canceled game and its unconfirmed held data were deleted.' })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] failed to discard canceled game', err)
    res.status(500).json({ message: 'Failed to discard canceled game.' })
  } finally {
    connection?.release()
  }
})

// PATCH archive state for a completed or forfeited game.
router.patch('/games/:id/archive', async (req, res) => {
  const { archived } = req.body || {}
  if (typeof archived !== 'boolean') {
    return res.status(400).json({ message: 'archived must be a boolean.' })
  }

  try {
    const [[game]] = await db.query('SELECT game_id, status FROM games WHERE game_id = ?', [req.params.id])
    if (!game) return res.status(404).json({ message: 'Game not found.' })
    if (archived && !['completed', 'forfeited'].includes(game.status)) {
      return res.status(400).json({ message: 'Only completed or forfeited games can be archived.' })
    }

    await db.query(
      'UPDATE games SET archived_at = ? WHERE game_id = ?',
      [archived ? new Date() : null, req.params.id]
    )
    req.app.get('io')?.emit('scheduleUpdated', {
      action: archived ? 'archived' : 'restored',
      gameId: Number(req.params.id),
    })
    res.json({ message: archived ? 'Game archived.' : 'Game restored.' })
  } catch (err) {
    console.error('[Admin] failed to update game archive state', err)
    res.status(500).json({ message: 'Failed to update game archive state.' })
  }
})

// POST create game
router.post('/games', async (req, res) => {
  const { league_id, home_team_id, away_team_id, scheduled_time, venue, bracket_stage } = req.body
  if (!league_id || !home_team_id || !away_team_id || !scheduled_time)
    return res.status(400).json({ message: 'League, teams, and schedule are required.' })
  const validBracketStages = ['quarterfinal', 'semifinal', 'final', 'third_place']
  if (bracket_stage && !validBracketStages.includes(bracket_stage))
    return res.status(400).json({ message: 'Invalid bracket stage.' })
  const scheduledDate = parseLocalDateTime(scheduled_time)
  if (!scheduledDate)
    return res.status(400).json({ message: 'Please enter a valid date and time.' })
  if (scheduledDate.date < new Date())
    return res.status(400).json({ message: 'Cannot schedule games in the past. Please choose now or a future time.' })
  try {
    const [[league]] = await db.query('SELECT league_id FROM leagues WHERE league_id = ?', [league_id])
    if (!league) return res.status(400).json({ message: 'Selected league does not exist.' })

    const [teams] = await db.query(
      'SELECT team_id, league_id FROM teams WHERE team_id IN (?, ?)',
      [home_team_id, away_team_id]
    )
    if (teams.length !== 2) return res.status(400).json({ message: 'Both selected teams must exist.' })
    if (teams.some(team => String(team.league_id) !== String(league_id)))
      return res.status(400).json({ message: 'Both teams must belong to the selected league.' })
    const understaffedTeams = await getTeamsBelowMinimum(db, league_id, [home_team_id, away_team_id])
    if (understaffedTeams.length) {
      return res.status(409).json({ message: formatRosterMinimumError(understaffedTeams) })
    }

    const [result] = await db.query(
      'INSERT INTO games (league_id, home_team_id, away_team_id, scheduled_time, venue, status, bracket_stage) VALUES (?,?,?,?,?,?,?)',
        [league_id, home_team_id, away_team_id, scheduledDate.mysqlValue, venue || '', 'upcoming', bracket_stage || null]
    )
    const io = req.app.get('io')
    io?.emit('scheduleUpdated', { action: 'created', gameId: result.insertId })
    res.status(201).json({ message: 'Game created.', game_id: result.insertId })
  } catch (err) {
    res.status(500).json({ message: 'Failed to create game.' })
  }
})

console.log('[Admin] registering highlight-image route')
router.post('/highlight-image', handleHighlightUpload, async (req, res) => {
  console.log('[Admin] highlight-image request', req.method, req.originalUrl)
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No image uploaded.' })
    }

    const imagePath = `/uploads/highlights/${req.file.filename}`
    const dataFile = path.join(__dirname, '../data/highlight.json')

    if (fs.existsSync(dataFile)) {
      try {
        const existing = JSON.parse(fs.readFileSync(dataFile, 'utf8'))
        if (existing.image && existing.image.startsWith('/uploads/highlights/')) {
          const oldFilename = path.basename(existing.image)
          const oldFilePath = path.join(__dirname, '../uploads/highlights', oldFilename)
          if (fs.existsSync(oldFilePath)) fs.unlinkSync(oldFilePath)
        }
      } catch (_) {
        // ignore old image cleanup failures
      }
    }

    res.json({ message: 'Highlight image uploaded.', image: imagePath })
  } catch (err) {
    console.error('[Admin] highlight image upload failed', err)
    res.status(500).json({ message: 'Failed to upload highlight image.' })
  }
})

// ── Highlight link management (admin only) ─────────────────
router.get('/highlight-link', async (req, res) => {
  try {
    const file = path.join(__dirname, '../data/highlight.json')
    if (!fs.existsSync(file)) return res.json({ link: null, title: null, image: null })
    const content = fs.readFileSync(file, 'utf8')
    const obj = JSON.parse(content)
    res.json({
      link: obj.link || null,
      title: obj.title || null,
      image: obj.image || null
    })
  } catch (err) {
    res.status(500).json({ message: 'Failed to read highlight link.' })
  }
})

router.post('/highlight-link', async (req, res) => {
  try {
    console.log('[Admin] highlight-link save request', { user: req.user?.username, body: req.body })
    const { link, title, image } = req.body
    const dir = path.join(__dirname, '../data')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'highlight.json')
    const payload = {
      link: link || null,
      title: title || null,
      image: image || null
    }
    fs.writeFileSync(file, JSON.stringify(payload))
    const io = req.app.get('io')
    io?.emit('highlightUpdated', payload)
    res.json({ message: 'Highlight link saved.' })
  } catch (err) {
    console.error('[Admin] highlight-link save failed', err)
    res.status(500).json({ message: 'Failed to save highlight link.' })
  }
})

// GET the active and starting players for a game.
router.get('/games/:id/lineup', async (req, res) => {
  const gameId = Number(req.params.id)
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    return res.status(400).json({ message: 'Invalid game ID.' })
  }
  try {
    const lineup = await readGameLineup(db, gameId)
    if (!lineup) return res.status(404).json({ message: 'Game not found.' })
    res.json(lineup)
  } catch (err) {
    console.error('[Admin] failed to fetch game lineup', err)
    res.status(500).json({ message: 'Failed to fetch game lineup.' })
  }
})

// Initialize a lineup for an active game created before lineup management existed.
router.post('/games/:id/lineup', async (req, res) => {
  const gameId = Number(req.params.id)
  const lineup = normalizeStartingLineup(req.body?.lineup)
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    return res.status(400).json({ message: 'Invalid game ID.' })
  }
  if (!lineup) {
    return res.status(400).json({ message: 'Select exactly five different players for each team.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(`
      SELECT game_id, status, current_quarter, home_team_id, away_team_id,
             home_score, away_score
      FROM games
      WHERE game_id = ?
      FOR UPDATE
    `, [gameId])
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (!['live', 'halftime'].includes(game.status)) {
      await connection.rollback()
      return res.status(409).json({ message: 'A lineup can only be initialized for an active game.' })
    }

    const error = await saveGameLineup(connection, game, lineup, false)
    if (error) {
      await connection.rollback()
      return res.status(409).json({ message: error })
    }
    await connection.commit()

    const updatedLineup = await readGameLineup(db, gameId)
    emitGameLineup(req.app.get('io'), updatedLineup)
    res.json(updatedLineup)
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] failed to initialize game lineup', err)
    res.status(500).json({ message: 'Failed to initialize game lineup.' })
  } finally {
    connection?.release()
  }
})

// Replace an active player or fill a spot left open by a foul-out.
router.post('/games/:id/lineup/substitute', async (req, res) => {
  const gameId = Number(req.params.id)
  const incomingPlayerId = Number(req.body?.incoming_player_id)
  const outgoingValue = req.body?.outgoing_player_id
  const outgoingPlayerId = outgoingValue == null || outgoingValue === '' ? null : Number(outgoingValue)
  if (!Number.isSafeInteger(gameId) || gameId < 1 ||
      !Number.isSafeInteger(incomingPlayerId) || incomingPlayerId < 1 ||
      (outgoingPlayerId !== null && (!Number.isSafeInteger(outgoingPlayerId) || outgoingPlayerId < 1))) {
    return res.status(400).json({ message: 'Invalid game or player ID.' })
  }
  if (outgoingPlayerId === incomingPlayerId) {
    return res.status(400).json({ message: 'Choose different players for a substitution.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(`
      SELECT game_id, status, home_team_id, away_team_id
      FROM games
      WHERE game_id = ?
      FOR UPDATE
    `, [gameId])
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (!['live', 'halftime'].includes(game.status)) {
      await connection.rollback()
      return res.status(409).json({ message: 'Substitutions can only be made during an active game.' })
    }
    const [[lineupCount]] = await connection.query(
      'SELECT COUNT(*) AS player_count FROM game_lineups WHERE game_id = ?',
      [gameId]
    )
    if (Number(lineupCount.player_count) === 0) {
      await connection.rollback()
      return res.status(409).json({ message: 'Set the current five for both teams before making substitutions.' })
    }

    const playerIds = [incomingPlayerId, ...(outgoingPlayerId === null ? [] : [outgoingPlayerId])]
    const placeholders = playerIds.map(() => '?').join(', ')
    const [players] = await connection.query(`
      SELECT p.player_id, p.team_id, p.verification_status, COALESCE(ps.fouls, 0) AS fouls,
             COALESCE(gl.is_active, 0) AS is_active
      FROM players p
      LEFT JOIN player_stats ps ON ps.game_id = ? AND ps.player_id = p.player_id
      LEFT JOIN game_lineups gl ON gl.game_id = ? AND gl.player_id = p.player_id
      WHERE p.player_id IN (${placeholders})
      FOR UPDATE
    `, [gameId, gameId, ...playerIds])
    const playersById = new Map(players.map((player) => [Number(player.player_id), player]))
    const incoming = playersById.get(incomingPlayerId)
    const outgoing = outgoingPlayerId === null ? null : playersById.get(outgoingPlayerId)
    if (!incoming || incoming.verification_status !== 'verified' ||
        ![Number(game.home_team_id), Number(game.away_team_id)].includes(Number(incoming.team_id))) {
      await connection.rollback()
      return res.status(400).json({ message: 'The incoming player must be a verified player on a team in this game.' })
    }
    if (outgoingPlayerId !== null &&
        (!outgoing || Number(outgoing.team_id) !== Number(incoming.team_id) || Number(outgoing.is_active) !== 1)) {
      await connection.rollback()
      return res.status(409).json({ message: 'The outgoing player must be active on the same team.' })
    }

    const [[activeRow]] = await connection.query(`
      SELECT COUNT(*) AS active_count
      FROM game_lineups gl
      JOIN players p ON p.player_id = gl.player_id
      WHERE gl.game_id = ? AND p.team_id = ? AND gl.is_active = 1
    `, [gameId, incoming.team_id])
    const activeCount = Number(activeRow.active_count)
    if (!canSubstitutePlayer({
      activeCount,
      outgoingActive: Boolean(outgoing && Number(outgoing.is_active) === 1),
      incomingActive: Number(incoming.is_active) === 1,
      incomingFouls: Number(incoming.fouls),
    })) {
      await connection.rollback()
      const message = Number(incoming.fouls) >= MAX_PERSONAL_FOULS
        ? 'A player with six personal fouls cannot enter the game.'
        : 'Choose one active player to replace when all five spots are occupied, or fill an open spot.'
      return res.status(409).json({ message })
    }

    if (outgoingPlayerId !== null) {
      await connection.query(
        'UPDATE game_lineups SET is_active = 0 WHERE game_id = ? AND player_id = ?',
        [gameId, outgoingPlayerId]
      )
    }
    await connection.query(`
      INSERT INTO game_lineups (game_id, player_id, is_starter, is_active)
      VALUES (?, ?, 0, 1)
      ON DUPLICATE KEY UPDATE is_active = 1
    `, [gameId, incomingPlayerId])
    const [statsRows] = await connection.query(
      'SELECT stat_id FROM player_stats WHERE game_id = ? AND player_id = ? FOR UPDATE',
      [gameId, incomingPlayerId]
    )
    if (statsRows.length) {
      await connection.query(
        'UPDATE player_stats SET played = 1 WHERE game_id = ? AND player_id = ?',
        [gameId, incomingPlayerId]
      )
    } else {
      await connection.query(
        'INSERT INTO player_stats (game_id, player_id, played) VALUES (?, ?, 1)',
        [gameId, incomingPlayerId]
      )
    }
    await connection.commit()

    const updatedLineup = await readGameLineup(db, gameId)
    emitGameLineup(req.app.get('io'), updatedLineup)
    res.json(updatedLineup)
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] substitution failed', err)
    res.status(500).json({ message: 'Failed to make substitution.' })
  } finally {
    connection?.release()
  }
})

// PATCH update game status
router.patch('/games/:id/status', async (req, res) => {
  const { status, link } = req.body
  if (!['upcoming','live','halftime','completed','forfeited'].includes(status))
    return res.status(400).json({ message: 'Invalid status.' })
  if (status === 'live' && link && !isValidUrl(link))
    return res.status(400).json({ message: 'Invalid live stream URL. Use http:// or https://.' })
  const startingLineup = status === 'live' ? normalizeStartingLineup(req.body?.starting_lineup) : null
  if (status === 'live' && req.body?.starting_lineup && !startingLineup) {
    return res.status(400).json({ message: 'Select exactly five different players for each team.' })
  }

  let connection
  let gameId = Number(req.params.id)
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(`
      SELECT game_id, status, current_quarter, home_team_id, away_team_id,
             home_score, away_score
      FROM games
      WHERE game_id = ?
      FOR UPDATE
    `, [gameId])
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (game.status === 'canceled') {
      await connection.rollback()
      return res.status(409).json({ message: 'Canceled games cannot be restarted or have their status changed.' })
    }
    if (game.status === 'upcoming' && status === 'halftime') {
      await connection.rollback()
      return res.status(409).json({ message: 'A game must start with its starting five before it can enter halftime.' })
    }
    if (status === 'live' && ['completed', 'forfeited'].includes(game.status)) {
      await connection.rollback()
      return res.status(409).json({ message: 'Completed games cannot be restarted.' })
    }
    if (status === 'completed' &&
        (!['live', 'halftime'].includes(game.status) || Number(game.current_quarter || 1) !== 4)) {
      await connection.rollback()
      return res.status(409).json({ message: 'A game can only be completed during the final quarter.' })
    }
    if (status === 'live' && game.status === 'upcoming') {
      if (Number(game.current_quarter || 1) !== 1) {
        await connection.rollback()
        return res.status(409).json({ message: 'The starting lineup can only be set before the first quarter.' })
      }
      if (!startingLineup) {
        await connection.rollback()
        return res.status(409).json({ message: 'Choose five starting players for each team before starting the game.' })
      }
      const lineupError = await saveGameLineup(connection, game, startingLineup, true)
      if (lineupError) {
        await connection.rollback()
        return res.status(409).json({ message: lineupError })
      }
    } else if (status === 'live' && ['live', 'halftime'].includes(game.status)) {
      const [[lineupCount]] = await connection.query(
        'SELECT COUNT(*) AS player_count FROM game_lineups WHERE game_id = ?',
        [gameId]
      )
      if (Number(lineupCount.player_count) === 0) {
        await connection.rollback()
        return res.status(409).json({ message: 'Initialize the current five for both teams before resuming the game.' })
      }
    }

    let finalHomeScore = Number(game.home_score || 0)
    let finalAwayScore = Number(game.away_score || 0)
    if (status === 'completed') {
      const [[scoreTotals]] = await connection.query(`
        SELECT
          COALESCE(SUM(CASE WHEN p.team_id = ? THEN ps.points ELSE 0 END), 0) AS home_score,
          COALESCE(SUM(CASE WHEN p.team_id = ? THEN ps.points ELSE 0 END), 0) AS away_score
        FROM player_stats ps
        JOIN players p ON p.player_id = ps.player_id
        WHERE ps.game_id = ?
      `, [game.home_team_id, game.away_team_id, gameId])
      finalHomeScore = Number(scoreTotals.home_score || 0)
      finalAwayScore = Number(scoreTotals.away_score || 0)
    }

    if (status === 'live' && Object.prototype.hasOwnProperty.call(req.body, 'link')) {
      await connection.query(`
        UPDATE games
        SET status = ?, live_link = ?, home_score = ?, away_score = ?,
          ended_at = CASE WHEN ? IN ('completed', 'forfeited') THEN COALESCE(ended_at, NOW()) ELSE NULL END
        WHERE game_id = ?
      `, [status, link || null, finalHomeScore, finalAwayScore, status, gameId])
    } else {
      await connection.query(`
        UPDATE games
        SET status = ?, home_score = ?, away_score = ?,
          ended_at = CASE WHEN ? IN ('completed', 'forfeited') THEN COALESCE(ended_at, NOW()) ELSE NULL END
        WHERE game_id = ?
      `, [status, finalHomeScore, finalAwayScore, status, gameId])
    }
    await connection.commit()

    const io = req.app.get('io')
    const payload = {
      action: 'status_changed',
      gameId,
      status,
      homeScore: finalHomeScore,
      awayScore: finalAwayScore,
      currentQuarter: null,
    }

    if (status === 'live') {
      const [[liveGame]] = await db.query(`
        SELECT g.game_id, ht.team_name AS home_team_name, at.team_name AS away_team_name
        FROM games g
        JOIN teams ht ON g.home_team_id = ht.team_id
        JOIN teams at ON g.away_team_id = at.team_id
        WHERE g.game_id = ?
      `, [gameId])
      const livePayload = {
        action: 'live_started',
        gameId,
        status,
        home_team_name: liveGame?.home_team_name || null,
        away_team_name: liveGame?.away_team_name || null
      }
      io?.emit('gameLive', livePayload)
      if (startingLineup) emitGameLineup(io, await readGameLineup(db, gameId))
    }

    if (status === 'completed') {
      io?.to(`game_${gameId}`).emit('scoreUpdate', {
        gameId,
        homeScore: finalHomeScore,
        awayScore: finalAwayScore,
      })
    }
    io?.to(`game_${gameId}`).emit('statusUpdate', payload)
    io?.emit('scheduleUpdated', payload)
    res.json({ message: `Game status set to ${status}.` })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] failed to update game status', err)
    res.status(500).json({ message: 'Failed to update game status.' })
  } finally {
    connection?.release()
  }
})

// PATCH update game details (teams, venue, schedule)
router.patch('/games/:id', async (req, res) => {
  try {
    const allowed = ['home_team_id', 'away_team_id', 'scheduled_time', 'venue', 'bracket_stage']
    const fields = []
    const values = []
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        fields.push(`${key} = ?`)
        if (key === 'bracket_stage') {
          values.push(req.body.bracket_stage || null)
        } else if (key === 'scheduled_time') {
          const scheduledDate = parseLocalDateTime(req.body.scheduled_time)
          if (!scheduledDate) return res.status(400).json({ message: 'Please enter a valid date and time.' })
          if (scheduledDate.date < new Date()) return res.status(400).json({ message: 'Cannot schedule games in the past.' })
          values.push(scheduledDate.mysqlValue)
        } else {
          values.push(req.body[key])
        }
      }
    }

    if (Object.prototype.hasOwnProperty.call(req.body, 'bracket_stage')) {
      const validBracketStages = ['quarterfinal', 'semifinal', 'final', 'third_place']
      if (req.body.bracket_stage && !validBracketStages.includes(req.body.bracket_stage))
        return res.status(400).json({ message: 'Invalid bracket stage.' })
    }

    if (fields.length === 0) return res.status(400).json({ message: 'No valid fields to update.' })

    const [[currentGame]] = await db.query(`
      SELECT g.game_id, g.league_id, g.home_team_id, g.away_team_id, g.bracket_id, l.status AS league_status
      FROM games g
      JOIN leagues l ON l.league_id = g.league_id
      WHERE g.game_id = ?
    `, [req.params.id])
    if (!currentGame) return res.status(404).json({ message: 'Game not found.' })

    const homeTeamId = req.body.home_team_id !== undefined
      ? Number(req.body.home_team_id)
      : Number(currentGame.home_team_id)
    const awayTeamId = req.body.away_team_id !== undefined
      ? Number(req.body.away_team_id)
      : Number(currentGame.away_team_id)
    if (homeTeamId === awayTeamId)
      return res.status(400).json({ message: 'Home and away teams must be different.' })
    const teamsChanged = homeTeamId !== Number(currentGame.home_team_id) ||
      awayTeamId !== Number(currentGame.away_team_id)
    if (teamsChanged && currentGame.bracket_id) {
      return res.status(409).json({ message: 'Use Replace in Games Management to change participants in a bracket game.' })
    }
    if (teamsChanged && currentGame.league_status === 'active') {
      return res.status(409).json({ message: 'Game participants cannot be switched while the league is active.' })
    }

    if (teamsChanged) {
      const selectedTeamIds = [homeTeamId, awayTeamId].filter((teamId) => teamId > 0)
      const placeholders = selectedTeamIds.map(() => '?').join(', ')
      const [selectedTeams] = selectedTeamIds.length
        ? await db.query(
          `SELECT team_id, league_id FROM teams WHERE team_id IN (${placeholders})`,
          selectedTeamIds
        )
        : [[]]
      if (selectedTeams.length !== selectedTeamIds.length ||
          selectedTeams.some((team) => String(team.league_id) !== String(currentGame.league_id))) {
        return res.status(400).json({ message: 'Both game teams must belong to this league.' })
      }
      const understaffedTeams = await getTeamsBelowMinimum(db, currentGame.league_id, selectedTeamIds)
      if (understaffedTeams.length) {
        return res.status(409).json({ message: formatRosterMinimumError(understaffedTeams) })
      }
    }

    values.push(req.params.id)
    const sql = `UPDATE games SET ${fields.join(', ')} WHERE game_id = ?`
    await db.query(sql, values)

    // Return updated game
    const [rows] = await db.query(`
      SELECT g.*,
        ht.team_name AS home_team_name,
        at.team_name AS away_team_name
      FROM games g
      JOIN teams ht ON g.home_team_id = ht.team_id
      JOIN teams at ON g.away_team_id = at.team_id
      WHERE g.game_id = ?
    `, [req.params.id])
    if (rows.length === 0) return res.status(404).json({ message: 'Game not found.' })
    
    const io = req.app.get('io')
    io?.emit('scheduleUpdated', { action: 'updated', gameId: Number(req.params.id) })
    res.json(rows[0])
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Failed to update game.' })
  }
})

// Replace a bracket fixture while preserving its slot and progression links.
router.post('/games/:id/replace', async (req, res) => {
  const gameId = Number(req.params.id)
  const homeTeamId = Number(req.body?.home_team_id)
  const awayTeamId = Number(req.body?.away_team_id)
  const scheduledDate = parseLocalDateTime(req.body?.scheduled_time)
  const venue = typeof req.body?.venue === 'string' ? req.body.venue.trim() : ''

  if (!Number.isSafeInteger(gameId) || gameId < 1 ||
      !Number.isSafeInteger(homeTeamId) || homeTeamId < 1 ||
      !Number.isSafeInteger(awayTeamId) || awayTeamId < 1 ||
      homeTeamId === awayTeamId || !scheduledDate) {
    return res.status(400).json({ message: 'Choose two different teams and a valid replacement date and time.' })
  }
  if (scheduledDate.date < new Date()) {
    return res.status(400).json({ message: 'Replacement game must be scheduled for now or a future time.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()

    const [[game]] = await connection.query(`
      SELECT game_id, league_id, home_team_id, away_team_id, status, bracket_id,
             bracket_round, bracket_slot, next_game_id, next_game_side, winner_team_id
      FROM games
      WHERE game_id = ?
      FOR UPDATE
    `, [gameId])
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (!game.bracket_id) {
      await connection.rollback()
      return res.status(409).json({ message: 'Only games in a tournament bracket can be replaced this way.' })
    }
    if (!['upcoming', 'canceled', 'completed', 'forfeited'].includes(game.status)) {
      await connection.rollback()
      return res.status(409).json({ message: 'Cancel or finish the game before replacing its bracket fixture.' })
    }

    const [[bracket]] = await connection.query(
      'SELECT bracket_id, deleted_at FROM brackets WHERE bracket_id = ? FOR UPDATE',
      [game.bracket_id]
    )
    if (!bracket || bracket.deleted_at) {
      await connection.rollback()
      return res.status(409).json({ message: 'Only an active tournament fixture can be replaced.' })
    }

    const [[league]] = await connection.query(
      'SELECT status FROM leagues WHERE league_id = ?',
      [game.league_id]
    )
    const [selectedTeams] = await connection.query(
      'SELECT team_id, league_id FROM teams WHERE team_id IN (?, ?)',
      [homeTeamId, awayTeamId]
    )
    if (!league || selectedTeams.length !== 2 ||
        selectedTeams.some((team) => String(team.league_id) !== String(game.league_id))) {
      await connection.rollback()
      return res.status(400).json({ message: 'Both replacement teams must belong to this game’s league.' })
    }

    const teamsChanged = homeTeamId !== Number(game.home_team_id) ||
      awayTeamId !== Number(game.away_team_id)
    if (teamsChanged && league.status === 'active') {
      await connection.rollback()
      return res.status(409).json({ message: 'Game participants cannot be switched while the league is active.' })
    }
    const understaffedTeams = await getTeamsBelowMinimum(connection, game.league_id, [homeTeamId, awayTeamId])
    if (understaffedTeams.length) {
      await connection.rollback()
      return res.status(409).json({ message: formatRosterMinimumError(understaffedTeams) })
    }

    let nextGame = null
    let nextGameSide = null
    if (game.next_game_id) {
      [[nextGame]] = await connection.query(`
        SELECT game_id, status, home_team_id, away_team_id, home_score, away_score, winner_team_id
        FROM games
        WHERE game_id = ?
        FOR UPDATE
      `, [game.next_game_id])
      if (!nextGame) {
        await connection.rollback()
        return res.status(409).json({ message: 'The next-round fixture is missing; repair the bracket before replacing this game.' })
      }

      const [[nextStats]] = await connection.query(
        'SELECT COUNT(*) AS stat_count FROM player_stats WHERE game_id = ?',
        [nextGame.game_id]
      )
      if (nextGame.status !== 'upcoming' ||
          Number(nextGame.home_score || 0) > 0 ||
          Number(nextGame.away_score || 0) > 0 ||
          nextGame.winner_team_id ||
          Number(nextStats.stat_count) > 0) {
        await connection.rollback()
        return res.status(409).json({ message: 'This game cannot be replaced because its next-round game has already started or recorded results.' })
      }

      nextGameSide = ['home', 'away'].includes(game.next_game_side)
        ? game.next_game_side
        : Number(game.bracket_slot) % 2 === 1 ? 'home' : 'away'
    }

    const [[oldTeams]] = await connection.query(`
      SELECT home.team_name AS home_team_name, away.team_name AS away_team_name
      FROM teams home, teams away
      WHERE home.team_id = ? AND away.team_id = ?
    `, [game.home_team_id, game.away_team_id])
    const [[newTeams]] = await connection.query(`
      SELECT home.team_name AS home_team_name, away.team_name AS away_team_name
      FROM teams home, teams away
      WHERE home.team_id = ? AND away.team_id = ?
    `, [homeTeamId, awayTeamId])

    await connection.query('DELETE FROM player_stats WHERE game_id = ?', [gameId])
    await connection.query('DELETE FROM game_lineups WHERE game_id = ?', [gameId])
    await connection.query('DELETE FROM canceled_game_player_stats WHERE game_id = ?', [gameId])
    await connection.query('DELETE FROM game_cancellation_records WHERE game_id = ?', [gameId])
    await connection.query('DELETE FROM player_stat_quarter_baselines WHERE game_id = ?', [gameId])
    try {
      await connection.query('DELETE FROM game_logs WHERE game_id = ?', [gameId])
    } catch (err) {
      if (err.code !== 'ER_NO_SUCH_TABLE') throw err
    }

    if (nextGame && game.winner_team_id &&
        String(nextGame[`${nextGameSide}_team_id`]) === String(game.winner_team_id)) {
      await connection.query(
        `UPDATE games SET ${nextGameSide}_team_id = NULL WHERE game_id = ?`,
        [nextGame.game_id]
      )
    }

    await connection.query(`
      UPDATE games
      SET home_team_id = ?, away_team_id = ?, scheduled_time = ?, venue = ?,
          home_score = 0, away_score = 0, status = 'upcoming', current_quarter = 1,
          live_link = NULL, winner_team_id = NULL, ended_at = NULL, archived_at = NULL
      WHERE game_id = ?
    `, [homeTeamId, awayTeamId, scheduledDate.mysqlValue, venue || null, gameId])
    await connection.query(
      'INSERT INTO bracket_audit (bracket_id, league_id, action, user_id, note) VALUES (?, ?, ?, ?, ?)',
      [
        game.bracket_id,
        game.league_id,
        'game_replaced',
        req.user?.id || null,
        `${oldTeams?.home_team_name || 'Unknown'} vs ${oldTeams?.away_team_name || 'Unknown'} replaced with ${newTeams?.home_team_name || 'Unknown'} vs ${newTeams?.away_team_name || 'Unknown'} in round ${game.bracket_round}, slot ${game.bracket_slot}.`,
      ]
    )

    await connection.commit()
    req.app.get('io')?.emit('scheduleUpdated', {
      action: 'replaced',
      gameId,
      bracket_id: game.bracket_id,
    })
    res.json({ message: 'Bracket game replaced.', game_id: gameId })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] failed to replace bracket game', err)
    res.status(500).json({ message: 'Failed to replace bracket game.' })
  } finally {
    connection?.release()
  }
})

// DELETE game
router.delete('/games/:id', async (req, res) => {
  const gameId = Number(req.params.id)
  if (!Number.isSafeInteger(gameId) || gameId < 1) {
    return res.status(400).json({ message: 'Invalid game ID.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(
      `SELECT g.game_id, g.league_id, g.bracket_id,
              b.bracket_id AS tournament_bracket_id, b.deleted_at AS bracket_deleted_at,
              l.status AS league_status
       FROM games g
       LEFT JOIN brackets b ON b.bracket_id = g.bracket_id
       LEFT JOIN leagues l ON l.league_id = g.league_id
       WHERE g.game_id = ?
       FOR UPDATE`,
      [gameId]
    )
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
    const io = req.app.get('io')
    io?.emit('scheduleUpdated', { action: 'deleted', gameId, bracket_id: game.bracket_id })
    if (bracketGames) {
      io?.emit('bracketUpdated', { league_id: game.league_id, games: bracketGames })
    }
    res.json({ message: 'Game and its associated records deleted.' })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] failed to delete game', err)
    res.status(500).json({ message: 'Failed to delete game.' })
  } finally {
    if (connection) connection.release()
  }
})

// ── ANNOUNCEMENTS MANAGEMENT ───────────────────────────────
router.get('/announcements', async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT a.announcement_id, a.title, a.message, a.type, a.created_at,
             u.username AS author
      FROM announcements a
      LEFT JOIN users u ON a.author_id = u.id
      ORDER BY a.created_at DESC
    `)
    res.json(rows)
  } catch (err) {
    console.error('[Admin] failed to fetch announcements', err)
    res.status(500).json({ message: 'Failed to fetch announcements.' })
  }
})

router.post('/announcements', async (req, res) => {
  const { title, message, type } = req.body
  if (!title || !message) return res.status(400).json({ message: 'Title and message are required.' })
  const validTypes = ['general', 'schedule', 'live', 'important']
  if (type && !validTypes.includes(type)) return res.status(400).json({ message: 'Invalid announcement type.' })

  try {
    const [result] = await db.query(
      'INSERT INTO announcements (title, message, type, author_id) VALUES (?, ?, ?, ?)',
      [title, message, type || 'general', req.user?.id || null]
    )

    try {
      const [users] = await db.query(
        "SELECT email, username FROM users WHERE status = 'approved' AND email IS NOT NULL AND email <> ''"
      )
      await Promise.allSettled(
        users.map((user) => sendAnnouncementEmail(user.email, title, message, user.username))
      )
    } catch (mailErr) {
      console.error('[Admin] bulk announcement email failed:', mailErr)
    }

    const io = req.app.get('io')
    io?.emit('announcementCreated', { announcement_id: result.insertId, title, message, type: type || 'general' })
    res.status(201).json({ message: 'Announcement created.', announcement_id: result.insertId })
  } catch (err) {
    console.error('[Admin] failed to create announcement', err)
    res.status(500).json({ message: 'Failed to create announcement.' })
  }
})

router.patch('/announcements/:id', async (req, res) => {
  try {
    const allowed = ['title', 'message', 'type']
    const fields = []
    const values = []
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        fields.push(`${key} = ?`)
        values.push(req.body[key])
      }
    }
    if (fields.length === 0) return res.status(400).json({ message: 'No valid fields to update.' })
    if (req.body.type && !['general', 'schedule', 'live', 'important'].includes(req.body.type)) {
      return res.status(400).json({ message: 'Invalid announcement type.' })
    }
    values.push(req.params.id)
    await db.query(`UPDATE announcements SET ${fields.join(', ')} WHERE announcement_id = ?`, values)
    const io = req.app.get('io')
    io?.emit('announcementUpdated', { announcement_id: Number(req.params.id) })
    res.json({ message: 'Announcement updated.' })
  } catch (err) {
    console.error('[Admin] failed to update announcement', err)
    res.status(500).json({ message: 'Failed to update announcement.' })
  }
})

router.delete('/announcements/:id', async (req, res) => {
  try {
    await db.query('DELETE FROM announcements WHERE announcement_id = ?', [req.params.id])
    const io = req.app.get('io')
    io?.emit('announcementDeleted', { announcement_id: Number(req.params.id) })
    res.json({ message: 'Announcement deleted.' })
  } catch (err) {
    console.error('[Admin] failed to delete announcement', err)
    res.status(500).json({ message: 'Failed to delete announcement.' })
  }
})

// ── LIVE STATS UPDATES ──────────────────────────────────────
// POST /api/admin/player-stats/event — atomically record one box-score event.
router.post('/player-stats/event', async (req, res) => {
  const gameId = Number(req.body?.game_id)
  const playerId = Number(req.body?.player_id)
  const delta = getPlayerStatEventDelta({ action: req.body?.action, stat: req.body?.stat })
  if (!Number.isSafeInteger(gameId) || gameId < 1 || !Number.isSafeInteger(playerId) || playerId < 1) {
    return res.status(400).json({ message: 'Invalid game_id or player_id.' })
  }
  if (!delta) return res.status(400).json({ message: 'Invalid player-stat event.' })

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(
      'SELECT status, current_quarter, home_team_id, away_team_id FROM games WHERE game_id = ? FOR UPDATE',
      [gameId]
    )
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (!['live', 'halftime'].includes(game.status)) {
      await connection.rollback()
      return res.status(409).json({ message: 'Player stats can only be updated during an active game.' })
    }

    const [[player]] = await connection.query(
      'SELECT team_id FROM players WHERE player_id = ?',
      [playerId]
    )
    if (!player || ![Number(game.home_team_id), Number(game.away_team_id)].includes(Number(player.team_id))) {
      await connection.rollback()
      return res.status(400).json({ message: 'Player must belong to one of the teams in this game.' })
    }

    let [statsRows] = await connection.query(`
      SELECT played, points, field_goals_made, field_goals_attempted,
             three_pointers_made, three_pointers_attempted,
             free_throws_made, free_throws_attempted,
             offensive_rebounds, defensive_rebounds, rebounds,
             assists, turnovers, steals, blocks, fouls
      FROM player_stats
      WHERE game_id = ? AND player_id = ?
      LIMIT 1
      FOR UPDATE
    `, [gameId, playerId])
    let currentStats = statsRows[0]
    const hadExistingStats = Boolean(currentStats)
    if (!currentStats) {
      await connection.query(
        'INSERT INTO player_stats (game_id, player_id) VALUES (?, ?)',
        [gameId, playerId]
      )
      const insertedStats = await connection.query(`
        SELECT played, points, field_goals_made, field_goals_attempted,
               three_pointers_made, three_pointers_attempted,
               free_throws_made, free_throws_attempted,
               offensive_rebounds, defensive_rebounds, rebounds,
               assists, turnovers, steals, blocks, fouls
        FROM player_stats
        WHERE game_id = ? AND player_id = ?
        LIMIT 1
        FOR UPDATE
      `, [gameId, playerId])
      statsRows = insertedStats[0]
      currentStats = statsRows[0]
    }

    const currentQuarter = Number(game.current_quarter || 1)
    const quarterBaselineFields = [
      'played',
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
    let [[quarterBaseline]] = await connection.query(`
      SELECT ${quarterBaselineFields.join(', ')}
      FROM player_stat_quarter_baselines
      WHERE game_id = ? AND player_id = ? AND quarter = ?
      FOR UPDATE
    `, [gameId, playerId, currentQuarter])
    if (!quarterBaseline) {
      const shouldLockExistingTotals = currentQuarter > 1 && hadExistingStats
      const baselineValues = quarterBaselineFields.map((field) =>
        shouldLockExistingTotals ? Number(currentStats[field] || 0) : 0
      )
      await connection.query(`
        INSERT INTO player_stat_quarter_baselines (
          game_id, player_id, quarter, ${quarterBaselineFields.join(', ')}
        ) VALUES (?, ?, ?, ${quarterBaselineFields.map(() => '?').join(', ')})
      `, [gameId, playerId, currentQuarter, ...baselineValues])
      quarterBaseline = Object.fromEntries(
        quarterBaselineFields.map((field, index) => [field, baselineValues[index]])
      )
    }

    const [[lineupPlayer]] = await connection.query(
      'SELECT is_active FROM game_lineups WHERE game_id = ? AND player_id = ? FOR UPDATE',
      [gameId, playerId]
    )
    const isCorrection = req.body?.action === 'stat_decrement' ||
      (typeof req.body?.action === 'string' && req.body.action.startsWith('undo_'))
    if ((!lineupPlayer || Number(lineupPlayer.is_active) !== 1) && !isCorrection) {
      await connection.rollback()
      return res.status(409).json({ message: 'Only players currently on the court can receive live stat updates.' })
    }
    if (req.body?.action === 'player_appearance_undo' &&
        Number(lineupPlayer?.is_active) === 1) {
      await connection.rollback()
      return res.status(409).json({ message: 'Players currently on the court cannot be marked as not having played.' })
    }
    if (Number(currentStats.fouls) >= MAX_PERSONAL_FOULS && !isCorrection) {
      await connection.rollback()
      return res.status(409).json({ message: 'This player has fouled out and cannot receive more game stats.' })
    }

    if (!canApplyPlayerStatEvent({
      action: req.body?.action,
      stat: req.body?.stat,
      stats: currentStats,
      baseline: quarterBaseline,
    })) {
      await connection.rollback()
      const currentQuarterStats = Object.fromEntries(
        quarterBaselineFields.map((field) => [
          field,
          Number(currentStats[field] || 0) - Number(quarterBaseline[field] || 0),
        ])
      )
      const quarterCorrectionIsValid = canApplyPlayerStatEvent({
        action: req.body?.action,
        stat: req.body?.stat,
        stats: currentQuarterStats,
      })
      return res.status(409).json({
        message: !quarterCorrectionIsValid
          ? `Only stats recorded in quarter ${currentQuarter} can be corrected.`
          : 'This stat cannot be undone because it would make the player totals invalid.',
      })
    }

    const changes = Object.entries(delta).filter(([field]) => field !== 'played')
    const updateFields = changes.map(([field]) => `${field} = COALESCE(${field}, 0) + ?`)
    const updateValues = changes.map(([, amount]) => amount)
    updateFields.push('played = ?')
    updateValues.push(req.body?.action === 'player_appearance_undo' ? 0 : 1)
    const reboundDelta = delta.offensive_rebounds || delta.defensive_rebounds || 0
    if (reboundDelta) {
      updateFields.push('rebounds = COALESCE(rebounds, 0) + ?')
      updateValues.push(reboundDelta)
    }
    updateValues.push(gameId, playerId)
    await connection.query(
      `UPDATE player_stats SET ${updateFields.join(', ')} WHERE game_id = ? AND player_id = ?`,
      updateValues
    )

    const [[homeTotal]] = await connection.query(
      'SELECT COALESCE(SUM(ps.points), 0) AS score FROM player_stats ps JOIN players p ON p.player_id = ps.player_id WHERE ps.game_id = ? AND p.team_id = ?',
      [gameId, game.home_team_id]
    )
    const [[awayTotal]] = await connection.query(
      'SELECT COALESCE(SUM(ps.points), 0) AS score FROM player_stats ps JOIN players p ON p.player_id = ps.player_id WHERE ps.game_id = ? AND p.team_id = ?',
      [gameId, game.away_team_id]
    )
    await connection.query(
      'UPDATE games SET home_score = ?, away_score = ? WHERE game_id = ?',
      [Number(homeTotal?.score || 0), Number(awayTotal?.score || 0), gameId]
    )

    const [updatedStats] = await connection.query(`
      SELECT played, points, field_goals_made, field_goals_attempted,
             three_pointers_made, three_pointers_attempted,
             free_throws_made, free_throws_attempted,
             offensive_rebounds, defensive_rebounds, rebounds,
             assists, turnovers, steals, blocks, fouls
      FROM player_stats
      WHERE game_id = ? AND player_id = ?
      LIMIT 1
    `, [gameId, playerId])
    let updatedLineup = null
    if (delta.fouls === 1 && Number(updatedStats[0]?.fouls) === MAX_PERSONAL_FOULS) {
      await connection.query(
        'UPDATE game_lineups SET is_active = 0 WHERE game_id = ? AND player_id = ?',
        [gameId, playerId]
      )
      updatedLineup = await readGameLineup(connection, gameId)
    }
    await connection.commit()

    const scorePayload = {
      gameId,
      homeScore: Number(homeTotal?.score || 0),
      awayScore: Number(awayTotal?.score || 0),
    }
    const io = req.app.get('io')
    io?.emit('playerStatsUpdated', {
      game_id: gameId,
      player_id: playerId,
      stats: updatedStats[0] || {},
    })
    emitGameLineup(io, updatedLineup)
    io?.emit('scoreUpdate', scorePayload)
    io?.emit('gameScoreUpdated', { ...scorePayload, playerId, stats: updatedStats[0] || {} })
    res.json({ stats: updatedStats[0] || {}, ...scorePayload })
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] player-stat event failed', err)
    res.status(500).json({ message: 'Failed to record player-stat event.' })
  } finally {
    connection?.release()
  }
})

// POST /api/admin/player-stats — update or create player stats for a game
router.post('/player-stats', async (req, res) => {
  const { game_id, player_id, points, rebounds, assists, steals, blocks, fouls, turnovers } = req.body

  // Validate required fields
  if (!game_id || !player_id) {
    return res.status(400).json({ message: 'game_id and player_id are required.' })
  }

  // Validate at least one stat is being updated
  const stats = { points, rebounds, assists, steals, blocks, fouls, turnovers }
  const hasStats = Object.values(stats).some(v => v !== undefined && v !== null)
  if (!hasStats) {
    return res.status(400).json({ message: 'At least one stat must be provided.' })
  }

  for (const [statName, value] of Object.entries(stats)) {
    if (value === undefined || value === null) continue
    const numericValue = Number(value)
    if (!Number.isSafeInteger(numericValue) || numericValue < 0) {
      return res.status(400).json({ message: `${statName} must be a non-negative integer.` })
    }
    if (statName === 'fouls' && numericValue > MAX_PERSONAL_FOULS) {
      return res.status(400).json({ message: 'A player cannot receive more than six personal fouls.' })
    }
    stats[statName] = numericValue
  }

  const gameId = Number(game_id)
  const playerId = Number(player_id)
  if (!Number.isSafeInteger(gameId) || gameId < 1 || !Number.isSafeInteger(playerId) || playerId < 1) {
    return res.status(400).json({ message: 'Invalid game_id or player_id.' })
  }

  let connection
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    const [[game]] = await connection.query(
      'SELECT status, home_team_id, away_team_id FROM games WHERE game_id = ? FOR UPDATE',
      [gameId]
    )
    if (!game) {
      await connection.rollback()
      return res.status(404).json({ message: 'Game not found.' })
    }
    if (!['live', 'halftime'].includes(game.status)) {
      await connection.rollback()
      return res.status(409).json({ message: 'Player stats can only be updated during an active game.' })
    }

    const [[player]] = await connection.query(
      'SELECT team_id FROM players WHERE player_id = ?',
      [playerId]
    )
    if (!player || ![Number(game.home_team_id), Number(game.away_team_id)].includes(Number(player.team_id))) {
      await connection.rollback()
      return res.status(400).json({ message: 'Player must belong to one of the teams in this game.' })
    }
    const [[lineupPlayer]] = await connection.query(
      'SELECT is_active FROM game_lineups WHERE game_id = ? AND player_id = ? FOR UPDATE',
      [gameId, playerId]
    )
    if (!lineupPlayer || Number(lineupPlayer.is_active) !== 1) {
      await connection.rollback()
      return res.status(409).json({ message: 'Only players currently on the court can receive live stat updates.' })
    }

    const [existing] = await connection.query(
      'SELECT stat_id FROM player_stats WHERE game_id = ? AND player_id = ?',
      [gameId, playerId]
    )

    let result
    if (existing.length > 0) {
      const updateFields = []
      const updateValues = []
      for (const [key, value] of Object.entries(stats)) {
        if (value !== undefined && value !== null) {
          updateFields.push(`${key} = ?`)
          updateValues.push(value)
        }
      }
      updateValues.push(gameId, playerId)
      const updateSql = `UPDATE player_stats SET ${updateFields.join(', ')} WHERE game_id = ? AND player_id = ?`
      await connection.query(updateSql, updateValues)
      result = { message: 'Player stats updated.', game_id: gameId, player_id: playerId }
    } else {
      const insertFields = ['game_id', 'player_id']
      const insertValues = [gameId, playerId]
      const placeholders = ['?', '?']
      for (const [key, value] of Object.entries(stats)) {
        if (value !== undefined && value !== null) {
          insertFields.push(key)
          insertValues.push(value)
          placeholders.push('?')
        }
      }
      const insertSql = `INSERT INTO player_stats (${insertFields.join(', ')}) VALUES (${placeholders.join(', ')})`
      await connection.query(insertSql, insertValues)
      result = { message: 'Player stats created.', game_id: gameId, player_id: playerId }
    }

    const [[homeTotal]] = await connection.query(
      'SELECT COALESCE(SUM(ps.points), 0) AS score FROM player_stats ps JOIN players p ON p.player_id = ps.player_id WHERE ps.game_id = ? AND p.team_id = ?',
      [gameId, game.home_team_id]
    )
    const [[awayTotal]] = await connection.query(
      'SELECT COALESCE(SUM(ps.points), 0) AS score FROM player_stats ps JOIN players p ON p.player_id = ps.player_id WHERE ps.game_id = ? AND p.team_id = ?',
      [gameId, game.away_team_id]
    )
    await connection.query(
      'UPDATE games SET home_score = ?, away_score = ? WHERE game_id = ?',
      [Number(homeTotal?.score || 0), Number(awayTotal?.score || 0), gameId]
    )

    const [updatedStats] = await connection.query(
      'SELECT points, rebounds, assists, steals, blocks, fouls, turnovers FROM player_stats WHERE game_id = ? AND player_id = ?',
      [gameId, playerId]
    )
    let updatedLineup = null
    if (Number(updatedStats[0]?.fouls) >= MAX_PERSONAL_FOULS) {
      await connection.query(
        'UPDATE game_lineups SET is_active = 0 WHERE game_id = ? AND player_id = ?',
        [gameId, playerId]
      )
      updatedLineup = await readGameLineup(connection, gameId)
    }
    await connection.commit()

    const scorePayload = {
      gameId,
      homeScore: Number(homeTotal?.score || 0),
      awayScore: Number(awayTotal?.score || 0)
    }
    const io = req.app.get('io')
    io?.emit('playerStatsUpdated', {
      game_id: gameId,
      player_id: playerId,
      stats: updatedStats[0] || {}
    })
    emitGameLineup(io, updatedLineup)
    io?.emit('scoreUpdate', scorePayload)
    io?.emit('gameScoreUpdated', { ...scorePayload, playerId, stats: updatedStats[0] || {} })

    res.json(result)
  } catch (err) {
    if (connection) await connection.rollback()
    console.error('[Admin] player-stats update failed', err)
    res.status(500).json({ message: 'Failed to update player stats.' })
  } finally {
    connection?.release()
  }
})

module.exports = router
