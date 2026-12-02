import { useState, useEffect, useRef } from 'react'
import { Navigate } from 'react-router-dom'
import axios from 'axios'
import { useAuth } from '../context/AuthContext'

const styles = {
  page: {
    padding: 24,
    color: 'var(--text)',
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    position: 'relative',
  },
  titleSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    marginBottom: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: 700,
  },
  subtitle: {
    fontSize: 13,
    color: 'var(--text-muted)',
  },
  section: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 16,
    padding: 12,
    gap: 12,
    display: 'flex',
    flexDirection: 'column',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: 700,
    color: 'var(--text)',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  controlsContainer: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: 12,
  },
  control: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  select: {
    padding: 8,
    borderRadius: 8,
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-card)',
    color: 'var(--text)',
    fontSize: 13,
    cursor: 'pointer',
  },
  reportCardButtons: {
    display: 'flex',
    gap: 8,
    flexWrap: 'wrap',
  },
  smallButton: {
    padding: '6px 12px',
    borderRadius: 6,
    border: 'none',
    backgroundColor: 'var(--orange)',
    color: 'white',
    fontWeight: 600,
    cursor: 'pointer',
    fontSize: 12,
    transition: 'background-color 0.2s',
  },
  error: {
    background: '#fee2e2',
    border: '1px solid #fca5a5',
    color: '#991b1b',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
    fontSize: 13,
  },
  toastError: {
    position: 'fixed',
    top: 20,
    right: 20,
    zIndex: 1000,
    minWidth: 280,
    maxWidth: 'calc(100vw - 40px)',
    boxShadow: '0 12px 28px rgba(0,0,0,0.15)',
    borderRadius: 12,
    padding: '14px 16px',
    background: '#fee2e2',
    border: '1px solid #fca5a5',
    color: '#991b1b',
    fontSize: 13,
  },
}

export default function Reports() {
  const { user } = useAuth()
  const [leagues, setLeagues] = useState([])
  const [selectedLeague, setSelectedLeague] = useState('')
  const [options, setOptions] = useState({ teams: [], players: [], games: [] })
  const [reportType, setReportType] = useState('league-overview')
  const [selectedTeam, setSelectedTeam] = useState('')
  const [selectedPlayer, setSelectedPlayer] = useState('')
  const [selectedGame, setSelectedGame] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [gameStatus, setGameStatus] = useState('all')
  const [loading, setLoading] = useState(false)
  const [loadingOptions, setLoadingOptions] = useState(false)
  const [message, setMessage] = useState('')
  const timeoutRef = useRef(null)

  const reports = [
    { type: 'league-overview', title: 'League Overview', description: 'League snapshot, game status counts, team divisions, and verified roster sizes.' },
    { type: 'standings', title: 'Standings', description: 'Ranked team records, win percentage, scoring, point differential, and average points.' },
    { type: 'player-statistics', title: 'Player Statistics', description: 'League-wide leaders and verified-player season averages; optionally limit to one team.' },
    { type: 'player-summary', title: 'Player Report: Summary and Charts', description: 'Selected player season summary, performance charts, shooting percentages, and points by source.' },
    { type: 'player-box-score', title: 'Player Report: Box Score Detail', description: 'Selected player season totals and averages with a game-by-game box score log.' },
    { type: 'team-report', title: 'Team Report', description: 'Selected team record and roster player averages.' },
    { type: 'schedule-results', title: 'Schedule and Results', description: 'Games by date with scores, venue, status, bracket round, and winner where available.' },
    { type: 'game-box-score', title: 'Game Box Score', description: 'Full recorded player box score for one selected game.' },
    { type: 'bracket-summary', title: 'Tournament Bracket', description: 'Tournament progression by round, matchup, score, status, and recorded winner.' },
  ]

  useEffect(() => {
    fetchLeagues()
  }, [])

  const fetchLeagues = async () => {
    try {
      const res = await axios.get('/api/leagues')
      const nextLeagues = Array.isArray(res.data) ? res.data : []
      setLeagues(nextLeagues)
      if (nextLeagues.length > 0) {
        setSelectedLeague((current) => {
          const exists = nextLeagues.some((league) => String(league.league_id) === String(current))
          return exists ? current : nextLeagues[0].league_id
        })
      } else {
        setSelectedLeague('')
      }
    } catch (error) {
      setMessage(`Error loading leagues: ${error.message}`)
      clearTimeout(timeoutRef.current)
      timeoutRef.current = setTimeout(() => setMessage(''), 5000)
    }
  }

  useEffect(() => {
    if (!selectedLeague) return
    let active = true
    setLoadingOptions(true)
    const token = sessionStorage.getItem('aucaa_token')
    axios.get(`/api/reports/pdf/options/${selectedLeague}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).then((res) => {
      if (!active) return
      setOptions({
        teams: Array.isArray(res.data.teams) ? res.data.teams : [],
        players: Array.isArray(res.data.players) ? res.data.players : [],
        games: Array.isArray(res.data.games) ? res.data.games : [],
      })
      setSelectedTeam('')
      setSelectedPlayer('')
      setSelectedGame('')
    }).catch((error) => {
      if (!active) return
      setOptions({ teams: [], players: [], games: [] })
      setMessage(`Error loading report options: ${error.message}`)
      clearTimeout(timeoutRef.current)
      timeoutRef.current = setTimeout(() => setMessage(''), 5000)
    }).finally(() => {
      if (active) setLoadingOptions(false)
    })
    return () => { active = false }
  }, [selectedLeague])

  const selectedReport = reports.find((report) => report.type === reportType)
  const needsTeam = reportType === 'team-report'
  const needsPlayer = reportType === 'player-summary' || reportType === 'player-box-score'
  const needsGame = reportType === 'game-box-score'
  const supportsDateRange = [
    'league-overview', 'standings', 'player-statistics', 'player-summary',
    'player-box-score', 'team-report', 'schedule-results',
  ].includes(reportType)
  const availablePlayers = options.players.filter((player) =>
    !selectedTeam || String(player.team_id) === String(selectedTeam)
  )

  const downloadReport = async () => {
    setLoading(true)
    setMessage('')
    try {
      const token = sessionStorage.getItem('aucaa_token')
      const params = new URLSearchParams()
      if (startDate) params.set('start_date', startDate)
      if (endDate) params.set('end_date', endDate)
      if (selectedTeam && (needsTeam || needsPlayer || reportType === 'player-statistics')) {
        params.set('team_id', selectedTeam)
      }
      if (selectedPlayer && needsPlayer) params.set('player_id', selectedPlayer)
      if (selectedGame && needsGame) params.set('game_id', selectedGame)
      if (reportType === 'schedule-results') params.set('status', gameStatus)
      const query = params.toString()
      const response = await axios.get(`/api/reports/pdf/${reportType}/${selectedLeague}${query ? `?${query}` : ''}`, {
        responseType: 'blob',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })

      const url = window.URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', `aucaa-${reportType}-${selectedLeague}-${Date.now()}.pdf`)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)

      clearTimeout(timeoutRef.current)
      timeoutRef.current = setTimeout(() => setMessage(''), 5000)
    } catch (error) {
      setMessage(`✗ Error downloading report: ${error.message}`)
      clearTimeout(timeoutRef.current)
      timeoutRef.current = setTimeout(() => setMessage(''), 5000)
    } finally {
      setLoading(false)
    }
  }

  if (user && user.role !== 'admin' && user.role !== 'league_manager') {
    return <Navigate to="/highlights" replace />
  }

  if (!user) {
    return (
      <div style={styles.page}>
        <div style={styles.section}>
          <div style={styles.error}>
            You don't have permission to access reports. Contact an administrator.
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={styles.page}>
      <div style={styles.titleSection}>
        <div style={styles.title}>Reports</div>
        <div style={styles.subtitle}>Generate print-ready, static PDF reports by league</div>
      </div>

      <div style={styles.section}>
        <div style={styles.controlsContainer}>
          <div style={styles.control}>
            <label style={styles.label}>Select League</label>
            <select
              style={styles.select}
              value={selectedLeague}
              onChange={(e) => {
                setSelectedLeague(e.target.value)
                setSelectedTeam('')
                setSelectedPlayer('')
                setSelectedGame('')
              }}
              disabled={loading}
            >
              {leagues.length === 0 && <option value="">No leagues available</option>}
              {leagues.map((league) => (
                <option key={`league-${league.league_id}`} value={league.league_id}>
                  {league.name} ({league.season || 'TBA'})
                </option>
              ))}
            </select>
          </div>

          <div style={styles.control}>
            <label style={styles.label}>Report Template</label>
            <select
              style={styles.select}
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              disabled={loading}
            >
              {reports.map((report) => (
                <option key={report.type} value={report.type}>{report.title}</option>
              ))}
            </select>
          </div>

          {(needsTeam || needsPlayer || reportType === 'player-statistics') && (
            <div style={styles.control}>
              <label style={styles.label}>{needsTeam || needsPlayer ? 'Select Team' : 'Filter by Team (optional)'}</label>
              <select
                style={styles.select}
                value={selectedTeam}
                onChange={(event) => {
                  setSelectedTeam(event.target.value)
                  setSelectedPlayer('')
                }}
                disabled={loading}
              >
                {!needsTeam && !needsPlayer && <option value="">All teams in league</option>}
                {needsTeam && <option value="">Choose a team</option>}
                {needsPlayer && <option value="">Choose a team first</option>}
                {options.teams.map((team) => (
                  <option key={team.team_id} value={team.team_id}>
                    {team.team_name} ({team.division || 'Open'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {needsPlayer && (
            <div style={styles.control}>
              <label style={styles.label}>Select Verified Player</label>
              <select
                style={styles.select}
                value={selectedPlayer}
                onChange={(event) => setSelectedPlayer(event.target.value)}
                disabled={loading || !selectedTeam}
              >
                <option value="">{selectedTeam ? 'Choose a player' : 'Choose a team first'}</option>
                {availablePlayers.map((player) => (
                  <option key={player.player_id} value={player.player_id}>
                    {player.name} {player.jersey_number ? `(#${player.jersey_number})` : ''} · {player.team_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {needsGame && (
            <div style={styles.control}>
              <label style={styles.label}>Select Game</label>
              <select
                style={styles.select}
                value={selectedGame}
                onChange={(event) => setSelectedGame(event.target.value)}
                disabled={loading}
              >
                <option value="">Choose a game</option>
                {options.games.map((game) => (
                  <option key={game.game_id} value={game.game_id}>
                    {game.home_team} vs {game.away_team} · {game.status} · {game.scheduled_time ? new Date(game.scheduled_time).toLocaleDateString() : 'TBA'}
                  </option>
                ))}
              </select>
            </div>
          )}

          {reportType === 'schedule-results' && (
            <div style={styles.control}>
              <label style={styles.label}>Game Status</label>
              <select
                style={styles.select}
                value={gameStatus}
                onChange={(event) => setGameStatus(event.target.value)}
                disabled={loading}
              >
                <option value="all">All statuses</option>
                {['upcoming', 'live', 'halftime', 'completed', 'forfeited', 'canceled'].map((status) => (
                  <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>
                ))}
              </select>
            </div>
          )}

          {supportsDateRange && (
            <>
              <div style={styles.control}>
                <label style={styles.label}>From Date (optional)</label>
                <input
                  type="date"
                  style={styles.select}
                  value={startDate}
                  max={endDate || undefined}
                  onChange={(event) => setStartDate(event.target.value)}
                  disabled={loading}
                />
              </div>
              <div style={styles.control}>
                <label style={styles.label}>Through Date (optional)</label>
                <input
                  type="date"
                  style={styles.select}
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(event) => setEndDate(event.target.value)}
                  disabled={loading}
                />
              </div>
            </>
          )}
        </div>

        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', margin: 0 }}>
          {selectedReport?.description} PDFs are generated as static pages without editable form fields.
          Standard PDF editing, copying, and annotation permissions are restricted; those restrictions cannot prevent every third-party tool from modifying a downloaded file.
        </p>

        <div style={styles.reportCardButtons}>
          <button
            style={styles.smallButton}
            onClick={downloadReport}
            disabled={
              loading || loadingOptions || !selectedLeague ||
              (needsTeam && !selectedTeam) ||
              (needsPlayer && (!selectedTeam || !selectedPlayer)) ||
              (needsGame && !selectedGame)
            }
            onMouseEnter={(event) => (event.currentTarget.style.backgroundColor = '#e89b3c')}
            onMouseLeave={(event) => (event.currentTarget.style.backgroundColor = 'var(--orange)')}
          >
            {loading ? 'Generating PDF…' : 'Generate PDF'}
          </button>
        </div>
      </div>

      {message && (
        <div style={styles.toastError}>{message}</div>
      )}
    </div>
  )
}
