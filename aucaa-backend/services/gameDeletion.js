async function deleteGameDependents(connection, gameIds) {
  const ids = [...new Set(gameIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
  if (!ids.length) return

  const placeholders = ids.map(() => '?').join(', ')
  const deletes = [
    ['player_stats', false],
    ['game_lineups', true],
    ['canceled_game_player_stats', true],
    ['game_cancellation_records', true],
    ['player_stat_quarter_baselines', true],
    ['game_logs', true],
  ]

  for (const [table, optional] of deletes) {
    try {
      await connection.query(`DELETE FROM ${table} WHERE game_id IN (${placeholders})`, ids)
    } catch (err) {
      if (!optional || err.code !== 'ER_NO_SUCH_TABLE') throw err
    }
  }
}

async function deleteGamesByIds(connection, gameIds) {
  const ids = [...new Set(gameIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
  if (!ids.length) return 0

  const placeholders = ids.map(() => '?').join(', ')
  await connection.query(
    `UPDATE games SET next_game_id = NULL WHERE next_game_id IN (${placeholders})`,
    ids
  )
  await deleteGameDependents(connection, ids)
  const [result] = await connection.query(
    `DELETE FROM games WHERE game_id IN (${placeholders})`,
    ids
  )
  return result.affectedRows
}

async function deleteGameRecord(connection, gameId) {
  const id = Number(gameId)
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new TypeError('A valid game ID is required.')
  }

  const [[game]] = await connection.query(`
    SELECT next_game_id, next_game_side, bracket_slot, winner_team_id
    FROM games
    WHERE game_id = ?
    FOR UPDATE
  `, [id])
  if (!game) return 0

  if (game.next_game_id && game.winner_team_id) {
    const [[nextGame]] = await connection.query(`
      SELECT game_id, status, home_team_id, away_team_id, home_score, away_score, winner_team_id
      FROM games
      WHERE game_id = ?
      FOR UPDATE
    `, [game.next_game_id])
    const nextSide = ['home', 'away'].includes(game.next_game_side)
      ? game.next_game_side
      : Number(game.bracket_slot) % 2 === 1 ? 'home' : 'away'
    const nextTeamColumn = `${nextSide}_team_id`

    if (nextGame &&
        nextGame.status === 'upcoming' &&
        Number(nextGame.home_score || 0) === 0 &&
        Number(nextGame.away_score || 0) === 0 &&
        !nextGame.winner_team_id &&
        String(nextGame[nextTeamColumn]) === String(game.winner_team_id)) {
      const [[stats]] = await connection.query(
        'SELECT COUNT(*) AS row_count FROM player_stats WHERE game_id = ?',
        [nextGame.game_id]
      )
      let lineupCount = 0
      try {
        const [[lineup]] = await connection.query(
          'SELECT COUNT(*) AS row_count FROM game_lineups WHERE game_id = ?',
          [nextGame.game_id]
        )
        lineupCount = Number(lineup.row_count)
      } catch (err) {
        if (err.code !== 'ER_NO_SUCH_TABLE') throw err
      }

      if (Number(stats.row_count) === 0 && lineupCount === 0) {
        await connection.query(
          `UPDATE games SET ${nextTeamColumn} = NULL WHERE game_id = ?`,
          [nextGame.game_id]
        )
      }
    }
  }

  return deleteGamesByIds(connection, [id])
}

async function deleteGamesByBracket(connection, bracketId) {
  const [rows] = await connection.query(
    'SELECT game_id FROM games WHERE bracket_id = ? FOR UPDATE',
    [bracketId]
  )
  const gameIds = rows.map((row) => Number(row.game_id))
  if (!gameIds.length) return 0

  return deleteGamesByIds(connection, gameIds)
}

module.exports = {
  deleteGameDependents,
  deleteGameRecord,
  deleteGamesByIds,
  deleteGamesByBracket,
}
