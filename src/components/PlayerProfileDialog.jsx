import { useEffect, useState } from 'react'
import axios from 'axios'
import { playerStatDescriptions } from '../utils/statDescriptions'
import './PlayerProfileDialog.css'

function resolveUploadPath(path) {
  if (!path) return null
  return path.startsWith('/uploads/') ? path : `/uploads/${path}`
}

function displayNumber(value, fallback = '0.0') {
  return value === null || value === undefined ? fallback : value
}

export default function PlayerProfileDialog({ player, onClose, showCurrentGame = false }) {
  const [activeTab, setActiveTab] = useState('stats')
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    let active = true
    const loadStats = async () => {
      setLoading(true)
      setStats(null)
      setErrorMessage('')
      try {
        const { data } = await axios.get(`/api/players/${player.player_id}/stats`)
        if (active) setStats(data)
      } catch (error) {
        if (active) setErrorMessage(error.response?.data?.message || 'Failed to load player stats.')
      } finally {
        if (active) setLoading(false)
      }
    }

    loadStats()
    return () => { active = false }
  }, [player.player_id])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const initials = player.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()
  const live = player.stats || {}
  const liveStats = [
    { label: 'GP', value: live.played ? 1 : 0 },
    { label: 'PTS', value: displayNumber(live.points, 0) },
    { label: '2PT', value: `${Math.max(0, Number(live.field_goals_made || 0) - Number(live.three_pointers_made || 0))}/${Math.max(0, Number(live.field_goals_attempted || 0) - Number(live.three_pointers_attempted || 0))}` },
    { label: '3PT', value: `${displayNumber(live.three_pointers_made, 0)}/${displayNumber(live.three_pointers_attempted, 0)}` },
    { label: 'FT', value: `${displayNumber(live.free_throws_made, 0)}/${displayNumber(live.free_throws_attempted, 0)}` },
    { label: 'OREB', value: displayNumber(live.offensive_rebounds, 0) },
    { label: 'DREB', value: displayNumber(live.defensive_rebounds, 0) },
    { label: 'REB', value: displayNumber(live.rebounds, 0) },
    { label: 'AST', value: displayNumber(live.assists, 0) },
    { label: 'TOV', value: displayNumber(live.turnovers, 0) },
    { label: 'STL', value: displayNumber(live.steals, 0) },
    { label: 'BLK', value: displayNumber(live.blocks, 0) },
    { label: 'PF', value: displayNumber(live.fouls, 0) },
  ]

  const traditionalSplits = stats ? [
    ['GP', stats.games_played ?? 0],
    ['PTS', displayNumber(stats.ppg)],
    ['FGM', displayNumber(stats.fgm)],
    ['FGA', displayNumber(stats.fga)],
    ['FG%', `${stats.fg_pct ?? 0}%`],
    ['3PM', displayNumber(stats.three_pm)],
    ['3PA', displayNumber(stats.three_pa)],
    ['3P%', `${stats.three_pct ?? 0}%`],
    ['FTM', displayNumber(stats.ftm)],
    ['FTA', displayNumber(stats.fta)],
    ['FT%', `${stats.ft_pct ?? 0}%`],
    ['OREB', displayNumber(stats.oreb)],
    ['DREB', displayNumber(stats.dreb)],
    ['REB', displayNumber(stats.rpg)],
    ['AST', displayNumber(stats.apg)],
    ['TOV', displayNumber(stats.topg)],
    ['STL', displayNumber(stats.spg)],
    ['BLK', displayNumber(stats.bpg)],
    ['PF', displayNumber(stats.fpg)],
    ['DD2', stats.double_doubles ?? 0],
    ['TD3', stats.triple_doubles ?? 0],
  ] : []

  const careerTotals = stats ? [
    { label: 'Total Points', value: stats.total_points ?? 0, color: 'var(--orange)' },
    { label: 'Total Rebounds', value: stats.total_rebounds ?? 0, color: '#38bdf8' },
    { label: 'Total Assists', value: stats.total_assists ?? 0, color: '#4ade80' },
    { label: 'Total Steals', value: stats.total_steals ?? 0, color: '#f472b6' },
    { label: 'Total Blocks', value: stats.total_blocks ?? 0, color: '#a78bfa' },
    { label: 'Total Fouls', value: stats.total_fouls ?? 0, color: '#ef4444' },
    { label: 'Turnovers', value: stats.total_turnovers ?? 0, color: 'var(--text-muted)' },
    { label: 'Games Played', value: stats.games_played ?? 0, color: 'var(--text)' },
  ] : []

  const bio = [
    { label: 'Full Name', value: player.name },
    { label: 'Date of Birth', value: player.date_of_birth ? new Date(player.date_of_birth).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }) : 'Not provided' },
    { label: 'Height', value: player.height || 'Not provided' },
    { label: 'Weight', value: player.weight || 'Not provided' },
    { label: 'Barangay', value: player.barangay || 'Not provided' },
    { label: 'Student ID', value: player.student_id || 'Not provided' },
    { label: 'Team', value: player.team_name || '—' },
    { label: 'Jersey Number', value: player.jersey_number ? `#${player.jersey_number}` : '—' },
    { label: 'Position', value: player.position || '—' },
  ]

  return (
    <div
      className="player-profile-dialog-backdrop"
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <section
        className="player-profile-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="player-profile-title"
      >
        <div className="player-profile-hero">
          <button type="button" className="player-profile-close" onClick={onClose} aria-label="Close player profile">×</button>
          <div className="player-profile-identity">
            <div className="player-profile-avatar">
              {player.profile_picture ? (
                <img src={resolveUploadPath(player.profile_picture)} alt="" />
              ) : initials}
            </div>
            <div className="player-profile-heading">
              <div>{player.team_name || 'Unassigned'} · #{player.jersey_number || '—'} · {player.position || '—'}</div>
              <h2 id="player-profile-title">{player.name}</h2>
            </div>
          </div>

          {!loading && stats && (
            <div className="player-profile-quick-stats">
              {[
                { label: 'PPG', value: stats.ppg ?? '0.0', color: 'var(--orange)' },
                { label: 'RPG', value: stats.rpg ?? '0.0', color: '#38bdf8' },
                { label: 'APG', value: stats.apg ?? '0.0', color: '#4ade80' },
                { label: 'SPG', value: stats.spg ?? '0.0', color: '#f472b6' },
                { label: 'BPG', value: stats.bpg ?? '0.0', color: '#a78bfa' },
                { label: 'FG%', value: `${stats.fg_pct ?? 0}%`, color: '#fbbf24' },
              ].map((item) => (
                <div key={item.label} title={playerStatDescriptions[item.label]}>
                  <strong style={{ color: item.color }}>{item.value}</strong>
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="player-profile-body">
          <div className="player-profile-tabs" role="tablist" aria-label="Player profile sections">
            {['stats', 'bio'].map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                className={activeTab === tab ? 'active' : ''}
                onClick={() => setActiveTab(tab)}
              >
                {tab === 'stats' ? 'Stats' : 'Bio'}
              </button>
            ))}
          </div>

          {activeTab === 'stats' ? (
            <div className="player-profile-stats">
              {showCurrentGame && (
                <>
                  <h3>Current Game</h3>
                  <div className="player-profile-current-game">
                    {liveStats.map((item) => (
                      <div key={item.label} title={playerStatDescriptions[item.label]}>
                        <span>{item.label}</span>
                        <strong>{item.value}</strong>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {loading ? (
                <div className="player-profile-message">Loading player stats...</div>
              ) : errorMessage ? (
                <div className="player-profile-message error" role="alert">{errorMessage}</div>
              ) : (
                <>
                  <h3>Traditional Splits — Per Game</h3>
                  <div className="player-profile-table-scroll">
                    <table className="player-profile-table">
                      <thead>
                        <tr>{traditionalSplits.map(([label]) => <th key={label} title={playerStatDescriptions[label]}>{label}</th>)}</tr>
                      </thead>
                      <tbody>
                        <tr>{traditionalSplits.map(([label, value]) => <td key={label} title={playerStatDescriptions[label]}>{value}</td>)}</tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="player-profile-note">
                    Minutes, plus/minus, and fantasy points are not shown because this system does not track on-court time or use a fantasy scoring formula.
                  </p>
                  <h3>Career Totals</h3>
                  <div className="player-profile-career-totals">
                    {careerTotals.map((item) => (
                      <div key={item.label}>
                        <strong style={{ color: item.color }}>{item.value}</strong>
                        <span>{item.label}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="player-profile-bio">
              {bio.map((item) => (
                <div key={item.label}>
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
