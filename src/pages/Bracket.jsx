import { useState, useEffect, useRef } from 'react'
import axios from 'axios'
import { useAuth } from '../context/AuthContext'
import { io } from 'socket.io-client'
import BracketSVG from '../components/BracketSVG'
import RoundRobinGrid from '../components/RoundRobinGrid'
import ConfirmModal from '../components/ConfirmModal'
import TeamRosterDialog from '../components/TeamRosterDialog'
import { GameDetailsPopup } from './Highlights'

const toDateTimeLocalInput = (date) => {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000)
  return localDate.toISOString().slice(0, 16)
}

export default function Bracket() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin' || user?.role === 'league_manager'
  const [leagueId, setLeagueId] = useState('')
  const [leagueOptions, setLeagueOptions] = useState([])
  const [league, setLeague] = useState(null)
  const [games, setGames] = useState([])
  const [teams, setTeams] = useState([])
  const [teamLeaders, setTeamLeaders] = useState([])
  const [viewTab, setViewTab] = useState('current')
  const [historyEntries, setHistoryEntries] = useState([])
  const [selectedHistoryId, setSelectedHistoryId] = useState('')
  const [historyBracket, setHistoryBracket] = useState(null)
  const [historyGames, setHistoryGames] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [loading, setLoading] = useState(true)
  const [confirmState, setConfirmState] = useState(null)
  const [teamCount, setTeamCount] = useState(0)
  const [participantCount, setParticipantCount] = useState('')
  const [tournamentFormat, setTournamentFormat] = useState('elimination')
  const [startTime, setStartTime] = useState('')
  const [notification, setNotification] = useState(null)
  const [selectedTeam, setSelectedTeam] = useState(null)
  const [selectedGame, setSelectedGame] = useState(null)
  const socketRef = useRef(null)
  const gamesRef = useRef([])
  const openTeam = (teamId, teamName) => {
    if (teamId == null) return
    const team = teams.find((item) => String(item.team_id) === String(teamId))
    const stats = teamLeaders.find((item) => String(item.team_id) === String(teamId))
    setSelectedTeam({
      ...(team || {}),
      ...(stats || {}),
      team_id: teamId,
      team_name: teamName || team?.team_name,
      league_id: leagueId,
    })
  }
  const teamNameLink = (teamId, teamName) => (
    teamId == null
      ? teamName || 'TBD'
      : (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            openTeam(teamId, teamName)
          }}
          onKeyDown={(event) => event.stopPropagation()}
          aria-label={`View ${teamName || 'team'} stats`}
          style={{
            padding: 0,
            border: 0,
            background: 'transparent',
            color: 'inherit',
            font: 'inherit',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          {teamName || 'TBD'}
        </button>
      )
  )

  const showNotification = (type, message) => {
    setNotification({ type, message })
  }

  useEffect(() => {
    if (!notification) return undefined
    const timer = window.setTimeout(() => setNotification(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notification])

  useEffect(() => {
    const loadLeagues = async () => {
      try {
        const res = await axios.get('/api/leagues')
        const leagues = res.data || []
        setLeagueOptions(leagues)

        if (!leagueId && leagues.length > 0) {
          const preferred = leagues.find(l => l.status === 'active') || leagues.find(l => l.status === 'upcoming') || leagues[0]
          setLeagueId(String(preferred.league_id))
        }
      } catch (err) {
        console.error('Failed to load leagues:', err)
      }
    }

    loadLeagues()
  }, [])

  useEffect(() => {
    if (leagueId) load()
  }, [leagueId])

  useEffect(() => {
    if (!leagueId || viewTab !== 'history') return undefined

    let active = true
    setHistoryLoading(true)
    setHistoryError('')
    setSelectedHistoryId('')
    setHistoryBracket(null)
    setHistoryGames([])

    axios.get(`/api/bracket/${leagueId}/history`)
      .then(({ data }) => {
        if (!active) return
        const entries = Array.isArray(data) ? data : []
        setHistoryEntries(entries)
        if (entries.length) setSelectedHistoryId(String(entries[0].bracket_id))
      })
      .catch((err) => {
        if (!active) return
        console.error('Failed to load tournament history', err)
        setHistoryEntries([])
        setHistoryError(err?.response?.data?.message || 'Failed to load tournament history.')
      })
      .finally(() => {
        if (active) setHistoryLoading(false)
      })

    return () => { active = false }
  }, [leagueId, viewTab])

  useEffect(() => {
    if (!leagueId || viewTab !== 'history' || !selectedHistoryId) return undefined

    let active = true
    setHistoryLoading(true)
    setHistoryError('')
    axios.get(`/api/bracket/${leagueId}/history/${selectedHistoryId}`)
      .then(({ data }) => {
        if (!active) return
        setHistoryBracket(data.bracket || null)
        setHistoryGames(Array.isArray(data.games) ? data.games : [])
      })
      .catch((err) => {
        if (!active) return
        console.error('Failed to load archived tournament', err)
        setHistoryBracket(null)
        setHistoryGames([])
        setHistoryError(err?.response?.data?.message || 'Failed to load archived tournament.')
      })
      .finally(() => {
        if (active) setHistoryLoading(false)
      })

    return () => { active = false }
  }, [leagueId, selectedHistoryId, viewTab])

  // Socket.IO: subscribe to bracket and active-game updates
  useEffect(() => {
    socketRef.current = io()
    socketRef.current.on('connect', () => {})
    socketRef.current.on('bracketUpdated', (payload) => {
      if (String(payload?.league_id) === String(leagueId)) {
        const updatedGames = payload.games || []
        gamesRef.current = updatedGames
        setGames(updatedGames)
        if (payload.format) {
          setTournamentFormat(payload.format)
          setLeague(current => current ? { ...current, format: payload.format } : current)
        }
      }
    })
    socketRef.current.on('scheduleUpdated', (payload) => {
      const updatedGameId = payload?.gameId
      if (updatedGameId && gamesRef.current.some(game => String(game.game_id) === String(updatedGameId))) {
        load()
      }
    })
    return () => { socketRef.current?.disconnect() }
  }, [leagueId])

  const load = async () => {
    setLoading(true)
    try {
      const [leagueRes, bracketRes, teamsRes, leadersRes] = await Promise.all([
        axios.get(`/api/leagues/${leagueId}`),
        axios.get(`/api/bracket/${leagueId}`),
        axios.get(`/api/teams?league_id=${leagueId}`),
        axios.get(`/api/teams/leaders/${leagueId}`)
      ])
      setLeague(leagueRes.data)
      setTournamentFormat(leagueRes.data.format || 'elimination')
      const loadedGames = Array.isArray(bracketRes.data) ? bracketRes.data : []
      gamesRef.current = loadedGames
      setGames(loadedGames)
      const loadedTeams = Array.isArray(teamsRes.data) ? teamsRes.data : []
      setTeams(loadedTeams)
      setTeamLeaders(Array.isArray(leadersRes.data) ? leadersRes.data : [])
      setTeamCount(loadedTeams.length)
      setParticipantCount(loadedTeams.length ? String(Math.min(loadedTeams.length, 32)) : '')
    } catch (err) {
      console.error('Failed to load bracket or league', err)
      setLeague(null)
      gamesRef.current = []
      setGames([])
      setTeams([])
      setTeamLeaders([])
      setTeamCount(0)
      setParticipantCount('')
    } finally { setLoading(false) }
  }

  const handleGenerate = async () => {
    const count = Number(participantCount)
    if (!Number.isInteger(count) || count < 2 || count > 32) {
      showNotification('error', 'Enter a whole number of participating teams from 2 to 32.')
      return
    }

    const startDate = new Date(startTime)
    if (!startTime || Number.isNaN(startDate.valueOf()) || startDate < new Date()) {
      showNotification('error', 'Choose a tournament start date and time in the future.')
      return
    }

    if (teamCount < count) {
      showNotification('error', `This league has ${teamCount} team${teamCount === 1 ? '' : 's'}; add at least ${count} before generating the tournament.`)
      return
    }

    const gameCount = tournamentFormat === 'round_robin' ? count * (count - 1) / 2 : count - 1
    const formatName = tournamentFormat === 'round_robin' ? 'round-robin schedule' : 'single-elimination bracket'
    setConfirmState({
      title: 'Generate tournament',
      message: `Generate a ${formatName} for ${count} teams? Its opening stage will start ${startDate.toLocaleString()}. Later stages will stay unscheduled for individual scheduling in Games Management. This will archive the current tournament and create ${gameCount} games.`,
      confirmText: 'Generate',
      tone: 'warning',
      icon: 'ti-layout-grid2',
      onConfirm: async () => {
        try {
          await axios.post('/api/bracket/generate', { league_id: leagueId, size: count, format: tournamentFormat, start_time: startTime })
          setConfirmState(null)
          showNotification('success', `${formatName[0].toUpperCase()}${formatName.slice(1)} generated successfully.`)
          await load()
        } catch (err) {
          console.error(err)
          setConfirmState(null)
          showNotification('error', err?.response?.data?.message || 'Failed to generate bracket.')
        }
      },
      onClose: () => setConfirmState(null),
    })
  }

  const handlePurge = async () => {
    setConfirmState({
      title: 'Purge tournament',
      message: `Permanently delete the active tournament and all ${games.length} associated game(s), including their stats and logs? This cannot be undone.`,
      confirmText: 'Purge Tournament',
      tone: 'danger',
      icon: 'ti-trash',
      onConfirm: async () => {
        try {
          await axios.delete(`/api/bracket/${leagueId}/purge`)
          setConfirmState(null)
          showNotification('success', 'Tournament and its associated games purged successfully.')
          await load()
        } catch (err) {
          console.error(err)
          setConfirmState(null)
          showNotification('error', err?.response?.data?.message || 'Failed to purge bracket.')
        }
      },
      onClose: () => setConfirmState(null),
    })
  }

  const handlePurgeHistory = () => {
    if (!historyBracket) return
    const bracketId = String(historyBracket.bracket_id)
    setConfirmState({
      title: 'Purge archived tournament',
      message: `Permanently delete this archived tournament and all ${historyGames.length} associated game(s), including their stats and logs? This cannot be undone.`,
      confirmText: 'Purge Archived Tournament',
      tone: 'danger',
      icon: 'ti-trash',
      onConfirm: async () => {
        try {
          await axios.delete(`/api/bracket/${leagueId}/history/${bracketId}`)
          setConfirmState(null)
          const remainingEntries = historyEntries.filter((entry) => String(entry.bracket_id) !== bracketId)
          setHistoryEntries(remainingEntries)
          setSelectedHistoryId(remainingEntries.length ? String(remainingEntries[0].bracket_id) : '')
          setHistoryBracket(null)
          setHistoryGames([])
          showNotification('success', 'Archived tournament and its games permanently deleted.')
        } catch (err) {
          console.error(err)
          setConfirmState(null)
          showNotification('error', err?.response?.data?.message || 'Failed to purge archived tournament.')
        }
      },
      onClose: () => setConfirmState(null),
    })
  }

  const handleAdvance = async (gameId) => {
    setConfirmState({
      title: 'Advance winner',
      message: 'Advance winner for this game? (admin only)',
      confirmText: 'Advance',
      tone: 'warning',
      icon: 'ti-arrow-up',
      onConfirm: async () => {
        try {
          await axios.put(`/api/bracket/${gameId}/advance`)
          setConfirmState(null)
          showNotification('success', 'Winner advanced successfully.')
          await load()
        } catch (err) {
          console.error(err)
          setConfirmState(null)
          showNotification('error', err?.response?.data?.message || 'Failed to advance winner.')
        }
      },
      onClose: () => setConfirmState(null),
    })
  }

  const participatingTeamIds = new Set(
    (viewTab === 'history' ? historyGames : games)
      .flatMap(game => [game.home_team_id, game.away_team_id])
      .filter(teamId => teamId !== null && teamId !== undefined)
      .map(Number)
  )
  const roundRobinTeams = teams.filter(team => participatingTeamIds.has(Number(team.team_id)))
  const displayedGames = viewTab === 'history' ? historyGames : games
  const displayedFormat = viewTab === 'history' ? historyBracket?.format : league?.format
  const displayedLoading = viewTab === 'history' ? historyLoading : loading
  const formatDate = (value) => value
    ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : 'Date unavailable'

  return (
    <div className="feed-area">
      {notification && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: 76,
            right: 20,
            zIndex: 1200,
            width: 360,
            maxWidth: 'calc(100vw - 40px)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '14px 16px',
            borderRadius: 12,
            border: notification.type === 'success' ? '1px solid #4ade80' : '1px solid #fb7185',
            background: notification.type === 'success' ? '#166534' : '#9f1239',
            color: '#ffffff',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
            fontWeight: 700,
          }}
        >
          <span style={{ fontSize: 18, lineHeight: 1 }}>{notification.type === 'success' ? '✓' : '!'}</span>
          <span style={{ flex: 1, lineHeight: 1.45 }}>{notification.message}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            aria-label="Close notification"
            style={{ background: 'transparent', color: '#fff', fontSize: 18, lineHeight: 1, cursor: 'pointer', padding: 0 }}
          >
            ×
          </button>
        </div>
      )}

      <ConfirmModal
        open={!!confirmState}
        title={confirmState?.title || 'Confirm action'}
        message={confirmState?.message}
        confirmText={confirmState?.confirmText || 'Confirm'}
        tone={confirmState?.tone || 'warning'}
        icon={confirmState?.icon || 'ti-alert-circle'}
        onConfirm={confirmState?.onConfirm || (() => setConfirmState(null))}
        onClose={confirmState?.onClose || (() => setConfirmState(null))}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>Tournament <span style={{ color: 'var(--orange)' }}>{viewTab === 'history' ? 'History' : 'Bracket'}</span></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            value={leagueId}
            onChange={(e) => {
              setLeagueId(e.target.value)
              setHistoryEntries([])
              setSelectedHistoryId('')
              setHistoryBracket(null)
              setHistoryGames([])
            }}
            style={{
              padding: '8px 10px', borderRadius: 8,
              background: 'var(--bg-panel)', border: '1px solid var(--border)',
              color: 'var(--text)', cursor: 'pointer', minWidth: 180
            }}
          >
            {leagueOptions.length === 0 && <option value="">Loading leagues...</option>}
            {leagueOptions.map((item) => (
              <option key={item.league_id} value={String(item.league_id)}>
                {item.name} ({item.status})
              </option>
            ))}
          </select>

          {viewTab === 'current' && isAdmin && (
            <>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
                Format
                <select
                  aria-label="Tournament format"
                  value={tournamentFormat}
                  onChange={(e) => setTournamentFormat(e.target.value)}
                  style={{
                    padding: '8px 10px', borderRadius: 8,
                    background: 'var(--bg-panel)', border: '1px solid var(--border)',
                    color: 'var(--text)', cursor: 'pointer'
                  }}
                >
                  <option value="elimination">Single elimination</option>
                  <option value="round_robin">Round robin</option>
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
                Teams
                <input
                  aria-label="Number of participating teams"
                  type="number"
                  min={2}
                  max={32}
                  step={1}
                  value={participantCount}
                  onChange={(e) => setParticipantCount(e.target.value)}
                  style={{
                    width: 82,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)',
                  }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
                Start date &amp; time
                <input
                  aria-label="Tournament start date and time"
                  type="datetime-local"
                  min={toDateTimeLocalInput(new Date())}
                  step={60}
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border)',
                    color: 'var(--text)',
                  }}
                />
              </label>
              <button
                onClick={handleGenerate}
                disabled={!leagueId || loading}
                style={{
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: '#f97316',
                  border: '1px solid #fb923c',
                  color: '#ffffff',
                  cursor: !leagueId || loading ? 'not-allowed' : 'pointer',
                  fontWeight: 700,
                  opacity: !leagueId || loading ? 0.6 : 1,
                  boxShadow: '0 8px 20px rgba(249, 115, 22, 0.28)',
                }}
              >
                Generate Tournament
              </button>
              <button onClick={handlePurge} style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--bg-panel)', border: '1px solid var(--border-md)', cursor: 'pointer', color: '#ffffff', fontWeight: 700 }}>Purge Tournament</button>
            </>
          )}
          {viewTab === 'current' && <button onClick={load} style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--bg-panel)', border: '1px solid var(--border-md)', color: '#ffffff', fontWeight: 700, cursor: 'pointer' }}>Refresh</button>}
        </div>
        {viewTab === 'current' && isAdmin && (
          <div style={{ marginTop: 8, color: 'var(--text-muted)', fontSize: 12 }}>
            The opening round starts at the selected time. Schedule later rounds individually in Games Management.
          </div>
        )}
        {viewTab === 'current' && isAdmin && teamCount > 32 && (
          <div style={{ marginTop: 12, color: 'var(--text-muted)', fontSize: 12 }}>
            This league has {teamCount} teams. Tournaments support up to 32; the first {participantCount || 32} teams by seed will participate.
          </div>
        )}
        {viewTab === 'current' && league?.format === 'round_robin' && (
          <div style={{ marginTop: 12, color: 'var(--text-muted)', fontSize: 12 }}>
            The active tournament uses a <strong>Round Robin</strong> schedule. Choose a format above to generate a replacement tournament.
          </div>
        )}
      </div>

      <div role="tablist" aria-label="Tournament views" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {[
          { id: 'current', label: 'Current Tournament' },
          { id: 'history', label: 'History' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={viewTab === tab.id}
            onClick={() => setViewTab(tab.id)}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: `1px solid ${viewTab === tab.id ? 'var(--orange)' : 'var(--border-md)'}`,
              background: viewTab === tab.id ? 'var(--orange-glow)' : 'var(--bg-panel)',
              color: viewTab === tab.id ? 'var(--orange)' : 'var(--text-muted)',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {viewTab === 'history' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
            Previous tournament
            <select
              aria-label="Previous tournament"
              value={selectedHistoryId}
              onChange={(event) => setSelectedHistoryId(event.target.value)}
              disabled={historyEntries.length === 0}
              style={{
                minWidth: 280,
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--bg-panel)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
                cursor: historyEntries.length ? 'pointer' : 'not-allowed',
              }}
            >
              {historyEntries.length === 0 && <option value="">{historyLoading ? 'Loading history...' : 'No previous tournaments'}</option>}
              {historyEntries.map((entry) => (
                <option key={entry.bracket_id} value={String(entry.bracket_id)}>
                  {formatDate(entry.created_at)} · {entry.format === 'round_robin' ? 'Round robin' : 'Elimination'} · {entry.size} teams
                </option>
              ))}
            </select>
          </label>
          {historyBracket && (
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
              {historyGames.filter((game) => game.status === 'completed' || game.status === 'forfeited').length} completed of {historyGames.length} games
            </span>
          )}
          {isAdmin && historyBracket && (
            <button
              type="button"
              onClick={handlePurgeHistory}
              style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--bg-panel)', border: '1px solid #ef4444', cursor: 'pointer', color: '#ef4444', fontWeight: 700 }}
            >
              Purge Archived Tournament
            </button>
          )}
        </div>
      )}

      <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        {displayedLoading && <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div>}
        {!displayedLoading && historyError && viewTab === 'history' && <div role="alert" style={{ padding: 24, textAlign: 'center', color: 'var(--live)' }}>{historyError}</div>}
        {!displayedLoading && !historyError && viewTab === 'history' && historyEntries.length === 0 && (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>No previous tournaments are available for this league.</div>
        )}
        {!displayedLoading && viewTab === 'current' && games.length === 0 && <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>No active tournament. Admins can generate one.</div>}
        {!displayedLoading && viewTab === 'history' && historyBracket && historyGames.length === 0 && (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>This archived tournament has no games.</div>
        )}

        {!displayedLoading && !historyError && displayedGames.length > 0 && (
          <div style={{ padding: 8 }}>
            {displayedFormat === 'round_robin' ? (
              <RoundRobinGrid teams={roundRobinTeams} games={displayedGames} onTeamClick={openTeam} onGameClick={setSelectedGame} />
            ) : (
              <>
                <BracketSVG games={displayedGames} onTeamClick={openTeam} onGameClick={setSelectedGame} />
                <div style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {displayedGames.map(g => (
                      <div
                        key={g.game_id}
                        onClick={() => setSelectedGame(g)}
                        style={{ padding: 8, borderRadius: 8, background: 'var(--bg-panel)', border: '1px solid var(--border)', minWidth: 220, cursor: 'pointer' }}
                      >
                        <div style={{ fontSize: 13, fontWeight: 700 }}>
                          {teamNameLink(g.home_team_id, g.home_team_name)} {g.home_team_id ? g.home_score ?? '-' : '-'} — {g.away_team_id ? g.away_score ?? '-' : '-'} {teamNameLink(g.away_team_id, g.away_team_name)}
                        </div>
                        <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{Number(g.bracket_round) === 0 ? 'Preliminary' : `R${g.bracket_round}`} S{g.bracket_slot}</div>
                            {g.bracket_stage && (
                              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{g.bracket_stage.replace('_', ' ')}</div>
                            )}
                          </div>
                          {viewTab === 'current' && isAdmin && g.home_team_id && g.away_team_id && <button onClick={(event) => { event.stopPropagation(); handleAdvance(g.game_id) }} onKeyDown={(event) => event.stopPropagation()} style={{ padding: '6px 8px' }}>Advance</button>}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation()
                              setSelectedGame(g)
                            }}
                            onKeyDown={(event) => event.stopPropagation()}
                            aria-label={`View game stats: ${g.home_team_name || 'TBD'} versus ${g.away_team_name || 'TBD'}`}
                            style={{ padding: '6px 8px', cursor: 'pointer' }}
                          >
                            Game stats
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {selectedTeam && (
        <TeamRosterDialog team={selectedTeam} onClose={() => setSelectedTeam(null)} />
      )}
      {selectedGame && (
        <GameDetailsPopup game={selectedGame} onClose={() => setSelectedGame(null)} />
      )}
    </div>
  )
}
