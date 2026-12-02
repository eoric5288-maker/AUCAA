import { useState, useEffect, useCallback } from 'react'
import axios from 'axios'
import { useSocket } from '../hooks/useSocket'
import ConfirmModal from '../components/ConfirmModal'
import LineupSelectionDialog from '../components/LineupSelectionDialog'
import PlayerProfileDialog from '../components/PlayerProfileDialog'
import './LiveScoreboard.css'

function toStatNumber(value) {
  const numericValue = Number(value)
  return Number.isFinite(numericValue) ? numericValue : 0
}

// ── Quick Stat Button ────────────────────────────────────────
function QuickButton({ label, onClick, variant = 'default', compact = false, disabled = false, ariaLabel, title }) {
  const baseStyle = {
    padding: compact ? '6px 8px' : '8px 12px',
    fontSize: compact ? '10px' : '12px',
    fontWeight: 700,
    border: 'none',
    borderRadius: 4,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
    transition: 'all 0.15s ease',
    whiteSpace: 'nowrap',
    minWidth: compact ? 'auto' : 45,
  }

  const variants = {
    default: { bg: 'rgba(59,130,246,0.15)', color: '#60a5fa', hover: 'rgba(59,130,246,0.3)' },
    success: { bg: 'rgba(34,197,94,0.15)', color: '#22c55e', hover: 'rgba(34,197,94,0.3)' },
    warning: { bg: 'rgba(249,115,22,0.15)', color: '#f97316', hover: 'rgba(249,115,22,0.3)' },
    danger: { bg: 'rgba(239,68,68,0.15)', color: '#ef4444', hover: 'rgba(239,68,68,0.3)' },
  }

  const style = variants[variant] || variants.default

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      style={{
        ...baseStyle,
        background: style.bg,
        color: style.color,
      }}
      onMouseEnter={(e) => { if (!disabled) e.target.style.background = style.hover }}
      onMouseLeave={(e) => { e.target.style.background = style.bg }}
    >
      {label}
    </button>
  )
}

function PlayerStatCard({ player, gameId, onUpdate, onOpenProfile, teamColor, isOnCourt, isStarter }) {
  const [stats, setStats] = useState({
    played: toStatNumber(player.stats?.played),
    points: toStatNumber(player.stats?.points),
    field_goals_made: toStatNumber(player.stats?.field_goals_made),
    field_goals_attempted: toStatNumber(player.stats?.field_goals_attempted),
    three_pointers_made: toStatNumber(player.stats?.three_pointers_made),
    three_pointers_attempted: toStatNumber(player.stats?.three_pointers_attempted),
    free_throws_made: toStatNumber(player.stats?.free_throws_made),
    free_throws_attempted: toStatNumber(player.stats?.free_throws_attempted),
    offensive_rebounds: toStatNumber(player.stats?.offensive_rebounds),
    defensive_rebounds: toStatNumber(player.stats?.defensive_rebounds),
    rebounds: toStatNumber(player.stats?.rebounds),
    assists: toStatNumber(player.stats?.assists),
    steals: toStatNumber(player.stats?.steals),
    blocks: toStatNumber(player.stats?.blocks),
    fouls: toStatNumber(player.stats?.fouls),
    turnovers: toStatNumber(player.stats?.turnovers),
  })
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const isFouledOut = stats.fouls >= 6
  const openProfile = () => onOpenProfile(player)

  useEffect(() => {
    if (!player.stats) return
    setStats((current) => Object.fromEntries(Object.keys(current).map((key) => [
      key,
      toStatNumber(player.stats[key] ?? current[key]),
    ])))
  }, [player.stats])

  const recordEvent = async (action, stat) => {
    setIsLoading(true)
    setErrorMessage('')
    try {
      const { data } = await axios.post('/api/admin/player-stats/event', {
        game_id: gameId,
        player_id: player.player_id,
        action,
        stat,
      })
      setStats((current) => ({ ...current, ...data.stats }))
      onUpdate?.(player.player_id, data.stats)
    } catch (err) {
      console.error('Failed to update stat:', err)
      setErrorMessage(err.response?.data?.message || 'Failed to record this stat.')
    } finally {
      setIsLoading(false)
    }
  }

  const shotControl = (made, attempted, missedAction, madeAction, shotLabel) => (
    <div className="live-shot-control">
      <button
        type="button"
        className="live-player-record"
        aria-label={`View ${player.name}'s ${shotLabel} stats`}
        onClick={openProfile}
      >
        {made}/{attempted}
      </button>
      <div className="live-shot-actions">
        <div className="live-shot-action-row">
          <span>Miss</span>
          <div className="live-adjust-buttons">
            <QuickButton
              label="-"
              ariaLabel={`Undo missed ${shotLabel}`}
              onClick={() => recordEvent(`undo_${missedAction}`)}
              variant="danger"
              compact
              disabled={isLoading || attempted <= made}
            />
            <QuickButton
              label="+"
              ariaLabel={`Add missed ${shotLabel}`}
              onClick={() => recordEvent(missedAction)}
              variant="warning"
              compact
              disabled={isLoading || !isOnCourt || isFouledOut}
            />
          </div>
        </div>
        <div className="live-shot-action-row">
          <span>Made</span>
          <div className="live-adjust-buttons">
            <QuickButton
              label="-"
              ariaLabel={`Undo made ${shotLabel}`}
              onClick={() => recordEvent(`undo_${madeAction}`)}
              variant="danger"
              compact
              disabled={isLoading || made === 0}
            />
            <QuickButton
              label="+"
              ariaLabel={`Add made ${shotLabel}`}
              onClick={() => recordEvent(madeAction)}
              variant="success"
              compact
              disabled={isLoading || !isOnCourt || isFouledOut}
            />
          </div>
        </div>
      </div>
    </div>
  )

  const statControl = (statName, variant = 'default') => (
    <div className="live-stat-control">
      <button
        type="button"
        className="live-player-record"
        aria-label={`View ${player.name}'s stats`}
        onClick={openProfile}
      >
        {stats[statName]}
      </button>
      <div className="live-adjust-buttons">
        <QuickButton
          label="-"
          ariaLabel={`Undo one ${statName.replace(/_/g, ' ')}`}
          onClick={() => recordEvent('stat_decrement', statName)}
          variant="danger"
          compact
          disabled={isLoading || toStatNumber(stats[statName]) === 0}
        />
        <QuickButton
          label="+"
          ariaLabel={`Add one ${statName.replace(/_/g, ' ')}`}
          onClick={() => recordEvent('stat_increment', statName)}
          variant={variant}
          compact
          disabled={isLoading || !isOnCourt || isFouledOut}
        />
      </div>
    </div>
  )

  return (
    <article className="live-player-card" style={{ borderLeftColor: teamColor, opacity: isLoading ? 0.65 : 1 }}>
      <div className="live-player-card-header">
        <div className="live-player-details">
          <button type="button" className="live-player-name" onClick={openProfile}>
            #{player.jersey_number || '?'} {player.name}
          </button>
          <div className="live-player-position">{player.position || 'N/A'}</div>
          {errorMessage && <div role="alert" className="live-player-error">{errorMessage}</div>}
        </div>
        <div className="live-player-appearance">
          <span>COURT</span>
          <strong style={{
            color: isFouledOut ? '#ef4444' : isOnCourt ? '#22c55e' : 'var(--text-muted)',
            fontSize: 9,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
          }}>
            {isFouledOut ? 'FOULED OUT' : isOnCourt ? 'ON COURT' : 'BENCH'}
            {isOnCourt && isStarter && <span style={{ fontSize: 8 }}>STARTER</span>}
          </strong>
        </div>
        <div className="live-player-points">
          <span>PTS</span>
          <button
            type="button"
            className="live-player-record"
            aria-label={`View ${player.name}'s stats`}
            onClick={openProfile}
          >
            {stats.points}
          </button>
        </div>
      </div>
      <div className="live-player-stats-grid">
      <div className="live-player-stat">
        <span>2PT</span>
        {shotControl(
          Math.max(0, stats.field_goals_made - stats.three_pointers_made),
          Math.max(0, stats.field_goals_attempted - stats.three_pointers_attempted),
          'two_point_missed',
          'two_point_made',
          '2-point shot'
        )}
      </div>
      <div className="live-player-stat">
        <span>3PT</span>
        {shotControl(stats.three_pointers_made, stats.three_pointers_attempted, 'three_point_missed', 'three_point_made', '3-point shot')}
      </div>
      <div className="live-player-stat">
        <span>FT</span>
        {shotControl(stats.free_throws_made, stats.free_throws_attempted, 'free_throw_missed', 'free_throw_made', 'free throw')}
      </div>
      <div className="live-player-stat">
        <span>OREB</span>
        {statControl('offensive_rebounds', 'success')}
      </div>
      <div className="live-player-stat">
        <span>DREB</span>
        {statControl('defensive_rebounds', 'success')}
      </div>
      <div className="live-player-stat live-player-stat-total">
        <span>REB</span>
        <button
          type="button"
          className="live-player-record"
          aria-label={`View ${player.name}'s stats`}
          onClick={openProfile}
        >
          {stats.rebounds}
        </button>
      </div>
      <div className="live-player-stat">
        <span>AST</span>
        {statControl('assists', 'success')}
      </div>
      <div className="live-player-stat">
        <span>TOV</span>
        {statControl('turnovers', 'warning')}
      </div>
      <div className="live-player-stat">
        <span>STL</span>
        {statControl('steals', 'default')}
      </div>
      <div className="live-player-stat">
        <span>BLK</span>
        {statControl('blocks', 'default')}
      </div>
      <div className="live-player-stat">
        <span>PF</span>
        {statControl('fouls', 'warning')}
      </div>
      </div>
    </article>
  )
}

function TeamLineupControls({ players, onSubstitute, busy }) {
  const [outgoingPlayerId, setOutgoingPlayerId] = useState('')
  const [incomingPlayerId, setIncomingPlayerId] = useState('')
  const activePlayers = players.filter((player) => player.is_on_court)
  const eligibleBenchPlayers = players.filter((player) =>
    !player.is_on_court &&
    player.verification_status === 'verified' &&
    toStatNumber(player.stats?.fouls) < 6
  )
  const activePlayerIds = activePlayers.map((player) => player.player_id).join(',')
  const benchPlayerIds = eligibleBenchPlayers.map((player) => player.player_id).join(',')
  const requiresOutgoing = activePlayers.length >= 5

  useEffect(() => {
    setOutgoingPlayerId('')
    setIncomingPlayerId('')
  }, [activePlayerIds, benchPlayerIds])

  const canSubstitute = Boolean(incomingPlayerId) &&
    (requiresOutgoing ? Boolean(outgoingPlayerId) : !outgoingPlayerId)
  const selectStyle = {
    minWidth: 0,
    flex: '1 1 150px',
    padding: '7px 8px',
    border: '1px solid var(--border)',
    borderRadius: 6,
    background: 'var(--bg-panel)',
    color: 'var(--text)',
    fontSize: 11,
  }

  return (
    <div style={{ marginBottom: 10, padding: 10, border: '1px solid var(--border)', borderRadius: 7, background: 'rgba(0,0,0,0.12)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 8, color: 'var(--text-muted)', fontSize: 11 }}>
        <strong style={{ color: activePlayers.length === 5 ? '#22c55e' : '#f97316' }}>
          On court: {activePlayers.length}/5
        </strong>
        <span>Fouled-out players cannot re-enter.</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <select
          aria-label="Player to substitute out"
          value={outgoingPlayerId}
          onChange={(event) => setOutgoingPlayerId(event.target.value)}
          disabled={busy || !requiresOutgoing}
          style={{ ...selectStyle, opacity: !requiresOutgoing ? 0.6 : 1 }}
        >
          <option value="">{requiresOutgoing ? 'Select player to sub out' : 'Open on-court spot'}</option>
          {activePlayers.map((player) => (
            <option key={player.player_id} value={player.player_id}>
              #{player.jersey_number || '?'} {player.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Player to substitute in"
          value={incomingPlayerId}
          onChange={(event) => setIncomingPlayerId(event.target.value)}
          disabled={busy || eligibleBenchPlayers.length === 0}
          style={selectStyle}
        >
          <option value="">Select player to sub in</option>
          {eligibleBenchPlayers.map((player) => (
            <option key={player.player_id} value={player.player_id}>
              #{player.jersey_number || '?'} {player.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy || !canSubstitute}
          onClick={() => onSubstitute({
            outgoing_player_id: outgoingPlayerId || null,
            incoming_player_id: Number(incomingPlayerId),
          })}
          style={{
            flex: '0 0 auto',
            padding: '7px 10px',
            border: 'none',
            borderRadius: 6,
            background: '#f97316',
            color: '#fff',
            fontSize: 11,
            fontWeight: 700,
            cursor: busy || !canSubstitute ? 'not-allowed' : 'pointer',
            opacity: busy || !canSubstitute ? 0.55 : 1,
          }}
        >
          {busy ? 'Saving...' : 'Substitute'}
        </button>
      </div>
    </div>
  )
}

// ── Main Component ────────────────────────────────────────────
export default function LiveScoreboard() {
  const { socket } = useSocket()
  const [games, setGames] = useState([])
  const [selectedGameId, setSelectedGameId] = useState(null)
  const [selectedGame, setSelectedGame] = useState(null)
  const [homePlayers, setHomePlayers] = useState([])
  const [awayPlayers, setAwayPlayers] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchHome, setSearchHome] = useState('')
  const [searchAway, setSearchAway] = useState('')
  const [profilePlayerId, setProfilePlayerId] = useState(null)
  const [isExpanded, setIsExpanded] = useState(false)
  const [pendingCanceledGames, setPendingCanceledGames] = useState([])
  const [confirmAction, setConfirmAction] = useState(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [lineupSetupOpen, setLineupSetupOpen] = useState(false)
  const [lineupSetupError, setLineupSetupError] = useState('')
  const [lineupBusy, setLineupBusy] = useState(false)

  // Load live games
  const loadGames = useCallback(async () => {
    try {
      const [gamesRes, pendingRes] = await Promise.all([
        axios.get('/api/games'),
        axios.get('/api/admin/games/canceled/pending'),
      ])
      const liveGames = gamesRes.data.filter((g) => ['live', 'halftime'].includes(g.status))
      setGames(liveGames)
      setPendingCanceledGames(pendingRes.data)
      setActionError('')
      setLoading(false)
    } catch (err) {
      console.error('Failed to load games:', err)
      setActionError(err.response?.data?.message || 'Failed to load live and canceled games.')
      setLoading(false)
    }
  }, [])

  const clearSelectedGame = () => {
    setSelectedGameId(null)
    setSelectedGame(null)
    setProfilePlayerId(null)
    setIsExpanded(false)
    setHomePlayers([])
    setAwayPlayers([])
    setLineupSetupOpen(false)
    setLineupSetupError('')
    setSearchHome('')
    setSearchAway('')
  }

  const confirmSelectedAction = async () => {
    if (!confirmAction || actionBusy) return
    setActionBusy(true)
    setActionError('')
    try {
      if (confirmAction.type === 'advance') {
        await axios.put(`/api/games/${selectedGameId}/score`, {
          home_score: selectedGame?.home_score || 0,
          away_score: selectedGame?.away_score || 0,
          current_quarter: confirmAction.nextQuarter,
          status: selectedGame?.status,
        })
        setSelectedGame((current) => ({ ...current, current_quarter: confirmAction.nextQuarter }))
      } else if (confirmAction.type === 'cancel') {
        await axios.post(`/api/admin/games/${selectedGameId}/cancel`)
        clearSelectedGame()
        await loadGames()
      } else if (confirmAction.type === 'complete') {
        await axios.patch(`/api/admin/games/${selectedGameId}/status`, { status: 'completed' })
        clearSelectedGame()
        await loadGames()
      } else if (confirmAction.type === 'confirmCanceled') {
        await axios.post(`/api/admin/games/${confirmAction.game.game_id}/confirm-cancellation`)
        await loadGames()
      } else if (confirmAction.type === 'discardCanceled') {
        await axios.delete(`/api/admin/games/${confirmAction.game.game_id}/discard-cancellation`, {
          data: { confirm_active_game_delete: true }
        })
        await loadGames()
      }
      setConfirmAction(null)
    } catch (err) {
      console.error('Failed to confirm game action:', err)
      setActionError(err.response?.data?.message || 'The game action could not be completed.')
      setConfirmAction(null)
    } finally {
      setActionBusy(false)
    }
  }

  // Load players for game
  const loadPlayersForGame = useCallback(async (gameId) => {
    try {
      const res = await axios.get('/api/games')
      const game = res.data.find((g) => g.game_id === gameId)
      if (!game) return

      setSelectedGame(game)

      const [playersRes, statsRes, lineupRes] = await Promise.all([
        axios.get('/api/players?all=true'),
        axios.get(`/api/games/${gameId}/stats`),
        axios.get(`/api/admin/games/${gameId}/lineup`),
      ])
      const allPlayers = playersRes.data
      const statsMap = {}
      statsRes.data.forEach((stat) => {
        statsMap[Number(stat.player_id)] = {
        played: stat.played,
          points: stat.points,
          field_goals_made: stat.field_goals_made,
          field_goals_attempted: stat.field_goals_attempted,
          three_pointers_made: stat.three_pointers_made,
          three_pointers_attempted: stat.three_pointers_attempted,
          free_throws_made: stat.free_throws_made,
          free_throws_attempted: stat.free_throws_attempted,
          offensive_rebounds: stat.offensive_rebounds,
          defensive_rebounds: stat.defensive_rebounds,
          rebounds: stat.rebounds,
          assists: stat.assists,
          turnovers: stat.turnovers,
          steals: stat.steals,
          blocks: stat.blocks,
          fouls: stat.fouls,
        }
      })
      const lineupData = lineupRes.data
      const lineupPlayersById = new Map(
        lineupData.players.map((player) => [Number(player.player_id), player])
      )

      const home = allPlayers
        .filter((p) => Number(p.team_id) === Number(game.home_team_id))
        .map((p) => ({
          ...p,
          is_on_court: Boolean(lineupPlayersById.get(Number(p.player_id))?.is_active),
          is_starter: Boolean(lineupPlayersById.get(Number(p.player_id))?.is_starter),
          stats: statsMap[Number(p.player_id)] || {
            played: 0,
            points: 0,
            field_goals_made: 0,
            field_goals_attempted: 0,
            three_pointers_made: 0,
            three_pointers_attempted: 0,
            free_throws_made: 0,
            free_throws_attempted: 0,
            offensive_rebounds: 0,
            defensive_rebounds: 0,
            rebounds: 0,
            assists: 0,
            turnovers: 0,
            steals: 0,
            blocks: 0,
            fouls: 0,
          },
        }))

      const away = allPlayers
        .filter((p) => Number(p.team_id) === Number(game.away_team_id))
        .map((p) => ({
          ...p,
          is_on_court: Boolean(lineupPlayersById.get(Number(p.player_id))?.is_active),
          is_starter: Boolean(lineupPlayersById.get(Number(p.player_id))?.is_starter),
          stats: statsMap[Number(p.player_id)] || {
            played: 0,
            points: 0,
            field_goals_made: 0,
            field_goals_attempted: 0,
            three_pointers_made: 0,
            three_pointers_attempted: 0,
            free_throws_made: 0,
            free_throws_attempted: 0,
            offensive_rebounds: 0,
            defensive_rebounds: 0,
            rebounds: 0,
            assists: 0,
            turnovers: 0,
            steals: 0,
            blocks: 0,
            fouls: 0,
          },
        }))

      setHomePlayers(home)
      setAwayPlayers(away)
      setLineupSetupOpen(!lineupData.initialized)
      setLineupSetupError('')
    } catch (err) {
      console.error('Failed to load players:', err)
      setActionError(err.response?.data?.message || 'Failed to load the game roster and lineup.')
    }
  }, [])

  const applyLineupUpdate = useCallback((lineupData) => {
    if (!lineupData) return
    const playersById = new Map(lineupData.players.map((player) => [Number(player.player_id), player]))
    setHomePlayers((players) => players.map((player) => {
      const lineupPlayer = playersById.get(Number(player.player_id))
      return {
        ...player,
        is_on_court: Boolean(lineupPlayer?.is_active),
        is_starter: Boolean(lineupPlayer?.is_starter),
        stats: lineupPlayer?.is_active ? { ...player.stats, played: 1 } : player.stats,
      }
    }))
    setAwayPlayers((players) => players.map((player) => {
      const lineupPlayer = playersById.get(Number(player.player_id))
      return {
        ...player,
        is_on_court: Boolean(lineupPlayer?.is_active),
        is_starter: Boolean(lineupPlayer?.is_starter),
        stats: lineupPlayer?.is_active ? { ...player.stats, played: 1 } : player.stats,
      }
    }))
    if (lineupData.initialized) {
      setLineupSetupOpen(false)
      setLineupSetupError('')
    }
  }, [])

  const initializeCurrentLineup = async ({ home, away }) => {
    if (!selectedGameId || lineupBusy) return
    setLineupBusy(true)
    setLineupSetupError('')
    try {
      const { data } = await axios.post(`/api/admin/games/${selectedGameId}/lineup`, {
        lineup: { home, away },
      })
      if (Number(data.game_id) === Number(selectedGameId)) applyLineupUpdate(data)
    } catch (err) {
      console.error('Failed to initialize the game lineup:', err)
      setLineupSetupError(err.response?.data?.message || 'Failed to save the current lineup.')
    } finally {
      setLineupBusy(false)
    }
  }

  const substitutePlayer = async (substitution) => {
    if (!selectedGameId || lineupBusy) return
    setLineupBusy(true)
    setActionError('')
    try {
      const { data } = await axios.post(
        `/api/admin/games/${selectedGameId}/lineup/substitute`,
        substitution
      )
      if (Number(data.game_id) === Number(selectedGameId)) applyLineupUpdate(data)
    } catch (err) {
      console.error('Failed to make substitution:', err)
      setActionError(err.response?.data?.message || 'Failed to make substitution.')
    } finally {
      setLineupBusy(false)
    }
  }

  // Socket listeners
  useEffect(() => {
    if (!socket) return

    const joinSelectedGame = () => {
      if (selectedGameId) socket.emit('joinGame', selectedGameId)
    }
    if (selectedGameId) {
      joinSelectedGame()
      socket.on('connect', joinSelectedGame)
    }

    const handleScoreUpdate = (data) => {
      if (Number(data.gameId) !== Number(selectedGameId)) return
      setSelectedGame((current) => current ? {
        ...current,
        home_score: data.homeScore,
        away_score: data.awayScore,
        current_quarter: data.currentQuarter ?? current.current_quarter,
      } : current)
    }

    const handleStatusChanged = async (data) => {
      if (!data) return
      const currentGameId = Number(selectedGameId)
      const nextGameId = Number(data.gameId)

      if (currentGameId && currentGameId === nextGameId && ['completed', 'canceled'].includes(data.status)) {
        setSelectedGameId(null)
        setSelectedGame(null)
        setProfilePlayerId(null)
        setIsExpanded(false)
        setHomePlayers([])
        setAwayPlayers([])
        setLineupSetupOpen(false)
        await loadGames()
        return
      }

      if (!currentGameId && nextGameId) {
        await loadGames()
      }
    }

    const handlePlayerStatsUpdated = (data) => {
      if (Number(data.game_id) !== Number(selectedGameId)) return

      setHomePlayers((prev) =>
        prev.map((p) =>
          Number(p.player_id) === Number(data.player_id)
            ? { ...p, stats: { ...p.stats, ...data.stats } }
            : p
        )
      )
      setAwayPlayers((prev) =>
        prev.map((p) =>
          Number(p.player_id) === Number(data.player_id)
            ? { ...p, stats: { ...p.stats, ...data.stats } }
            : p
        )
      )
    }

    const handleLineupUpdated = (data) => {
      if (Number(data?.game_id) !== Number(selectedGameId)) return
      applyLineupUpdate(data)
    }

    socket.on('scoreUpdate', handleScoreUpdate)
    socket.on('statusUpdate', handleStatusChanged)
    socket.on('scheduleUpdated', handleStatusChanged)
    socket.on('playerStatsUpdated', handlePlayerStatsUpdated)
    socket.on('lineupUpdated', handleLineupUpdated)
    return () => {
      if (selectedGameId) {
        socket.emit('leaveGame', selectedGameId)
        socket.off('connect', joinSelectedGame)
      }
      socket.off('scoreUpdate', handleScoreUpdate)
      socket.off('statusUpdate', handleStatusChanged)
      socket.off('scheduleUpdated', handleStatusChanged)
      socket.off('playerStatsUpdated', handlePlayerStatsUpdated)
      socket.off('lineupUpdated', handleLineupUpdated)
    }
  }, [socket, selectedGameId, loadGames, applyLineupUpdate])

  useEffect(() => {
    loadGames()
  }, [loadGames])

  const homeActiveCount = homePlayers.filter((player) => player.is_on_court).length
  const awayActiveCount = awayPlayers.filter((player) => player.is_on_court).length
  const filteredHome = homePlayers.filter((player) =>
    player.is_on_court && player.name.toLowerCase().includes(searchHome.toLowerCase())
  )
  const filteredAway = awayPlayers.filter((player) =>
    player.is_on_court && player.name.toLowerCase().includes(searchAway.toLowerCase())
  )
  const updatePlayerStats = (playerId, updatedStats) => {
    const updatePlayer = (players) => players.map((player) =>
      Number(player.player_id) === Number(playerId)
        ? { ...player, stats: { ...player.stats, ...updatedStats } }
        : player
    )
    setHomePlayers(updatePlayer)
    setAwayPlayers(updatePlayer)
  }
  const homeScore = homePlayers.reduce((total, player) => total + toStatNumber(player.stats?.points), 0)
  const awayScore = awayPlayers.reduce((total, player) => total + toStatNumber(player.stats?.points), 0)
  const currentQuarter = Number(selectedGame?.current_quarter ?? 1)
  const selectedProfilePlayer = [...homePlayers, ...awayPlayers].find(
    (player) => Number(player.player_id) === Number(profilePlayerId)
  )
  const openPlayerProfile = useCallback((player) => {
    setProfilePlayerId(Number(player.player_id))
  }, [])
  const closePlayerProfile = useCallback(() => setProfilePlayerId(null), [])

  if (loading) {
    return (
      <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>
        Loading live games...
      </div>
    )
  }

  return (
    <div className={`live-scoreboard${isExpanded ? ' live-scoreboard--expanded' : ''}`}>
      <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 4, color: 'var(--text)' }}>
        <i className="ti ti-live" style={{ marginRight: 8, color: '#ef4444', fontSize: 28 }} />
        Live Scoreboard Input
      </h1>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 20 }}>
        Live stats are enabled only for the five players on court. Players are automatically marked as having appeared; six personal fouls disqualifies a player.
      </p>
      {actionError && (
        <div role="alert" style={{ marginBottom: 16, padding: 12, borderRadius: 6, background: 'rgba(239,68,68,0.12)', color: '#ef4444', fontSize: 12 }}>
          {actionError}
        </div>
      )}

      {!selectedGameId ? (
        <>
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10, padding: 20 }}>
            <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16, color: 'var(--text)' }}>
              Select a Live Game
            </h2>
            {games.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
                <div style={{ fontSize: 14, marginBottom: 8 }}>No live games at the moment</div>
                <div style={{ fontSize: 12 }}>Start a game from Games Management to begin live scoring</div>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
                {games.map((game) => (
                  <button
                    key={game.game_id}
                    onClick={() => {
                      setSelectedGameId(game.game_id)
                      setHomePlayers([])
                      setAwayPlayers([])
                      setLineupSetupOpen(false)
                      setLineupSetupError('')
                      setActionError('')
                      loadPlayersForGame(game.game_id)
                    }}
                    style={{
                      padding: 16,
                      background: 'var(--bg-panel)',
                      border: '2px solid rgba(239,68,68,0.3)',
                      borderRadius: 8,
                      cursor: 'pointer',
                      transition: 'all 0.2s',
                      textAlign: 'left',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = '#ef4444'
                      e.currentTarget.style.transform = 'translateY(-2px)'
                      e.currentTarget.style.boxShadow = '0 4px 12px rgba(239,68,68,0.2)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'rgba(239,68,68,0.3)'
                      e.currentTarget.style.transform = 'translateY(0)'
                      e.currentTarget.style.boxShadow = 'none'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                          {game.home_team_name} vs {game.away_team_name}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          {game.league_name}
                        </div>
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                      Status: <strong style={{ color: '#ef4444' }}>LIVE</strong>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
          {pendingCanceledGames.length > 0 && (
            <div style={{ marginTop: 16, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10, padding: 20 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 16, color: 'var(--text)' }}>
                Canceled Games Awaiting Post-Game Confirmation
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
                {pendingCanceledGames.map((game) => (
                  <div key={game.game_id} style={{ padding: 16, background: 'var(--bg-panel)', border: '1px solid rgba(249,115,22,0.35)', borderRadius: 8 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                      {game.home_team_name} vs {game.away_team_name}
                    </div>
                    <div style={{ marginTop: 6, fontSize: 12, color: 'var(--text-muted)' }}>
                      {game.league_name} · Canceled in Q{game.current_quarter}
                    </div>
                    <div style={{ marginTop: 8, fontSize: 18, fontWeight: 800, color: 'var(--orange)' }}>
                      Held score: {game.held_home_score} – {game.held_away_score}
                    </div>
                    <div style={{ marginTop: 4, marginBottom: 12, fontSize: 11, color: 'var(--text-muted)' }}>
                      {game.held_player_count} player records held · {game.canceled_at ? new Date(game.canceled_at).toLocaleString() : 'Date unavailable'}
                    </div>
                    <div style={{ display: 'grid', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ type: 'confirmCanceled', game })}
                        style={{ padding: '8px 12px', border: 'none', borderRadius: 6, background: '#16a34a', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Confirm Post-Game & Record
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ type: 'discardCanceled', game })}
                        style={{ padding: '8px 12px', border: '1px solid #ef4444', borderRadius: 6, background: 'rgba(239,68,68,0.12)', color: '#ef4444', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Discard & Delete Game
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="live-scoreboard-game-actions">
            <button
              disabled={lineupBusy}
              onClick={clearSelectedGame}
              style={{ padding: '9px 16px', background: 'rgba(239,68,68,0.15)', color: '#ef4444', border: 'none', borderRadius: 6, fontWeight: 700, fontSize: 12, cursor: lineupBusy ? 'not-allowed' : 'pointer', opacity: lineupBusy ? 0.6 : 1 }}
            >
              Change Game
            </button>

            <div className="live-scoreboard-game-controls">
              <button
                type="button"
                className="live-scoreboard-expand-button"
                aria-pressed={isExpanded}
                onClick={() => setIsExpanded((expanded) => !expanded)}
              >
                {isExpanded ? 'Exit Expanded View' : 'Expand Input'}
              </button>
              {currentQuarter < 4 ? (
                <button
                  type="button"
                  onClick={() => setConfirmAction({ type: 'cancel' })}
                  style={{ padding: '9px 16px', background: '#dc2626', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 800, fontSize: 12, cursor: 'pointer' }}
                >
                  Cancel Game
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmAction({ type: 'complete' })}
                  style={{ padding: '9px 16px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 800, fontSize: 12, cursor: 'pointer' }}
                >
                  End Game
                </button>
              )}
            </div>
          </div>
          {/* Game Header with Score and Quarter */}
          <div className="live-scoreboard-game-header" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10, padding: 16, marginBottom: 20 }}>
            {/* Top Row: Teams and Scores */}
            <div className="live-scoreboard-game-score-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', marginBottom: 4 }}>
                  {selectedGame?.home_team_name}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {selectedGame?.league_name} • {selectedGame?.division} Division
                </div>
              </div>

              {/* Score Display - Center */}
              <div style={{ textAlign: 'center', margin: '0 32px' }}>
                <div className="live-scoreboard-game-score" style={{ fontSize: 48, fontWeight: 900, color: 'var(--text)', lineHeight: 1.1 }}>
                  <span style={{ color: 'rgba(59,130,246,0.8)' }}>{homeScore}</span>
                  <span style={{ fontSize: 24, color: 'var(--text-muted)', margin: '0 8px' }}>−</span>
                  <span style={{ color: 'rgba(249,115,22,0.8)' }}>{awayScore}</span>
                </div>
              </div>

              <div style={{ flex: 1, textAlign: 'right' }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', marginBottom: 4 }}>
                  {selectedGame?.away_team_name}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Away Team
                </div>
              </div>
            </div>

            {/* Quarter Controls */}
            <div style={{ display: 'flex', justifyContent: 'center', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              {/* Quarter Controls */}
              <div style={{ flex: '1 1 100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 6, fontWeight: 700, textTransform: 'uppercase' }}>
                  Current Quarter
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  {[1, 2, 3, 4].map((quarter) => {
                    const isCurrentQuarter = currentQuarter === quarter
                    const canAdvance = quarter === currentQuarter + 1
                    return (
                    <button
                      key={quarter}
                      type="button"
                      disabled={!canAdvance || actionBusy}
                      onClick={() => setConfirmAction({ type: 'advance', nextQuarter: quarter })}
                        style={{
                          padding: '6px 12px',
                          background: isCurrentQuarter ? 'rgba(249,115,22,0.3)' : 'var(--bg-panel)',
                          color: isCurrentQuarter ? '#f97316' : canAdvance ? 'var(--text)' : 'var(--text-muted)',
                          border: isCurrentQuarter ? '2px solid #f97316' : '1px solid var(--border)',
                          borderRadius: 6,
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: canAdvance ? 'pointer' : 'not-allowed',
                          opacity: canAdvance || isCurrentQuarter ? 1 : 0.55,
                          transition: 'all 0.2s',
                        }}
                        onMouseEnter={(e) => {
                          if (canAdvance && !isCurrentQuarter) {
                            e.target.style.borderColor = '#f97316'
                            e.target.style.background = 'rgba(249,115,22,0.1)'
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (canAdvance && !isCurrentQuarter) {
                            e.target.style.borderColor = 'var(--border)'
                            e.target.style.background = 'var(--bg-panel)'
                          }
                        }}
                      >
                        Q{quarter}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Change Game Button */}
              <button
                style={{ display: 'none' }}
                onClick={() => {
                  setSelectedGameId(null)
                  setSelectedGame(null)
                  setHomePlayers([])
                  setAwayPlayers([])
                  setSearchHome('')
                  setSearchAway('')
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(239,68,68,0.25)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'rgba(239,68,68,0.15)'
                }}
              >
                ← Change Game
              </button>
            </div>
          </div>

          {/* Wide table layout */}
          <div className="live-scoreboard-teams">
            {/* HOME TEAM */}
            <div>
              <div className="live-team-panel" style={{ '--team-accent': '#60a5fa', '--team-tint': 'rgba(96,165,250,0.15)' }}>
                <div className="live-team-heading" style={{ padding: '12px 16px', background: 'rgba(96,165,250,0.1)', borderBottom: '1px solid rgba(96,165,250,0.3)' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#60a5fa' }}>
                    {selectedGame?.home_team_name}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                    {homeActiveCount}/5 players on court
                  </div>
                </div>
                <div className="live-team-content">
                  <TeamLineupControls players={homePlayers} onSubstitute={substitutePlayer} busy={lineupBusy} />
                  <input
                    type="text"
                    placeholder="Search on-court players..."
                    value={searchHome}
                    onChange={(e) => setSearchHome(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      background: 'var(--bg-panel)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      fontSize: 12,
                      color: 'var(--text)',
                      marginBottom: 12,
                      fontFamily: 'inherit',
                    }}
                  />
                    {filteredHome.length === 0 ? (
                      <div className="live-scoreboard-empty">No players found</div>
                    ) : (
                      filteredHome.map((player) => (
                        <PlayerStatCard
                          key={player.player_id}
                          player={player}
                          gameId={selectedGameId}
                          onUpdate={updatePlayerStats}
                          onOpenProfile={openPlayerProfile}
                          teamColor="#60a5fa"
                          isOnCourt={player.is_on_court}
                          isStarter={player.is_starter}
                        />
                      ))
                    )}
                </div>
              </div>
            </div>

            {/* AWAY TEAM */}
            <div>
              <div className="live-team-panel" style={{ '--team-accent': '#f97316', '--team-tint': 'rgba(249,115,22,0.15)' }}>
                <div className="live-team-heading" style={{ padding: '12px 16px', background: 'rgba(249,115,22,0.1)', borderBottom: '1px solid rgba(249,115,22,0.3)' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#f97316' }}>
                    {selectedGame?.away_team_name}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                    {awayActiveCount}/5 players on court
                  </div>
                </div>
                <div className="live-team-content">
                  <TeamLineupControls players={awayPlayers} onSubstitute={substitutePlayer} busy={lineupBusy} />
                  <input
                    type="text"
                    placeholder="Search on-court players..."
                    value={searchAway}
                    onChange={(e) => setSearchAway(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      background: 'var(--bg-panel)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      fontSize: 12,
                      color: 'var(--text)',
                      marginBottom: 12,
                      fontFamily: 'inherit',
                    }}
                  />
                    {filteredAway.length === 0 ? (
                      <div className="live-scoreboard-empty">No players found</div>
                    ) : (
                      filteredAway.map((player) => (
                        <PlayerStatCard
                          key={player.player_id}
                          player={player}
                          gameId={selectedGameId}
                          onUpdate={updatePlayerStats}
                          onOpenProfile={openPlayerProfile}
                          teamColor="#f97316"
                          isOnCourt={player.is_on_court}
                          isStarter={player.is_starter}
                        />
                      ))
                    )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
      {selectedProfilePlayer && (
        <PlayerProfileDialog player={selectedProfilePlayer} onClose={closePlayerProfile} showCurrentGame />
      )}
      {selectedGameId && lineupSetupOpen && (
        <LineupSelectionDialog
          key={selectedGameId}
          game={selectedGame}
          homePlayers={homePlayers.filter((player) => player.verification_status === 'verified')}
          awayPlayers={awayPlayers.filter((player) => player.verification_status === 'verified')}
          title="Select the Current Five"
          description="This active game has no saved lineup yet. Select the five players currently on court for each team to enable live stat entry."
          confirmText="Set Current Lineup"
          roleLabel="selected"
          saving={lineupBusy}
          error={lineupSetupError}
          canClose={false}
          onConfirm={initializeCurrentLineup}
        />
      )}
      <ConfirmModal
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'advance'
            ? `Advance to Q${confirmAction.nextQuarter}?`
            : confirmAction?.type === 'cancel'
              ? 'Cancel this game?'
              : confirmAction?.type === 'complete'
                ? 'End and record this game?'
                : confirmAction?.type === 'discardCanceled'
                  ? Number(confirmAction.game.in_active_bracket) === 1 || confirmAction.game.league_status === 'active'
                    ? 'Delete this canceled game from the active tournament?'
                    : 'Delete this canceled game?'
                  : 'Confirm and record canceled-game data?'
        }
        message={
          confirmAction?.type === 'advance'
            ? `Confirm moving from Q${currentQuarter} to Q${confirmAction.nextQuarter}.`
            : confirmAction?.type === 'cancel'
              ? 'The game will be labeled canceled and its current scores and player stats will be held, not recorded. They can be recorded only after post-game confirmation.'
              : confirmAction?.type === 'complete'
                ? 'This will end the game and record its final score and player statistics.'
                : confirmAction?.type === 'discardCanceled'
                  ? `${Number(confirmAction.game.in_active_bracket) === 1
                    ? 'This game is in an active tournament bracket; deleting it may leave an empty bracket slot. '
                    : confirmAction.game.league_status === 'active'
                      ? 'This game is in an active league; deleting it affects standings. '
                      : ''}This permanently deletes ${confirmAction.game.home_team_name} vs ${confirmAction.game.away_team_name}, including its held ${confirmAction.game.held_home_score}–${confirmAction.game.held_away_score} score and ${confirmAction.game.held_player_count} held player-stat records. It will not be recorded in standings.`
                : confirmAction?.type === 'confirmCanceled'
                  ? `This will record the held ${confirmAction.game.held_home_score}–${confirmAction.game.held_away_score} score and ${confirmAction.game.held_player_count} player-stat records. The game will remain labeled canceled and will not count in standings.`
                  : ''
        }
        confirmText={
          actionBusy
            ? 'Saving…'
            : confirmAction?.type === 'advance'
              ? 'Advance Quarter'
              : confirmAction?.type === 'cancel'
                ? 'Cancel Game'
                : confirmAction?.type === 'complete'
                  ? 'End Game'
                  : confirmAction?.type === 'discardCanceled'
                    ? 'Delete Game & Held Data'
                    : 'Confirm & Record'
        }
        cancelText={
          confirmAction?.type === 'cancel'
            ? 'Keep Game Active'
            : confirmAction?.type === 'complete'
              ? 'Continue Game'
              : 'Cancel'
        }
        tone={
          confirmAction?.type === 'advance'
            ? 'info'
            : confirmAction?.type === 'complete' || confirmAction?.type === 'confirmCanceled'
              ? 'warning'
              : 'danger'
        }
        onConfirm={confirmSelectedAction}
        onClose={() => {
          if (!actionBusy) setConfirmAction(null)
        }}
      />
    </div>
  )
}
