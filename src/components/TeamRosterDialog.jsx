import { useEffect, useState } from 'react'
import axios from 'axios'
import { playerStatDescriptions } from '../utils/statDescriptions'
import './TeamRosterDialog.css'

const rosterStats = [
  { key: 'games_played', label: 'GP', integer: true },
  { key: 'ppg', label: 'PPG' },
  { key: 'rpg', label: 'RPG' },
  { key: 'apg', label: 'APG' },
  { key: 'spg', label: 'SPG' },
  { key: 'bpg', label: 'BPG' },
  { key: 'fgm', label: 'FGM' },
  { key: 'fga', label: 'FGA' },
  { key: 'fg_pct', label: 'FG%', percent: true },
  { key: 'three_pm', label: '3PM' },
  { key: 'three_pa', label: '3PA' },
  { key: 'three_pct', label: '3P%', percent: true },
  { key: 'ftm', label: 'FTM' },
  { key: 'fta', label: 'FTA' },
  { key: 'ft_pct', label: 'FT%', percent: true },
  { key: 'topg', label: 'TOV' },
]

function formatStat(player, stat) {
  const value = Number(player[stat.key] || 0)
  if (stat.percent) return `${value.toFixed(1)}%`
  if (stat.integer) return Math.round(value)
  return value.toFixed(1)
}

export default function TeamRosterDialog({ team, rosterUrl, onClose }) {
  const [roster, setRoster] = useState([])
  const [teamDetails, setTeamDetails] = useState(team)
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    let active = true
    const loadRoster = async () => {
      setLoading(true)
      setErrorMessage('')
      try {
        const { data: responseData } = await axios.get(rosterUrl || `/api/teams/${team.team_id}/roster`)
        if (!active) return
        let data = responseData
        let teamSummary = team

        if (Array.isArray(data)) {
          const { data: detailedRoster } = await axios.get(`/api/teams/${team.team_id}/roster`)
          data = detailedRoster
          if (team.league_id) {
            const { data: leagueTeams } = await axios.get(`/api/teams/leaders/${team.league_id}`)
            const stats = Array.isArray(leagueTeams)
              ? leagueTeams.find((item) => String(item.team_id) === String(team.team_id))
              : null
            if (stats) teamSummary = { ...teamSummary, ...stats }
          }
        }

        if (!Array.isArray(data?.players)) {
          throw new Error('The server returned an invalid team roster.')
        }
        if (!active) return
        setTeamDetails({ ...teamSummary, ...(data.team || {}) })
        setRoster(data.players)
      } catch (error) {
        if (active) {
          setErrorMessage(error.response?.data?.message || error.message || 'Failed to load team roster.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadRoster()
    return () => { active = false }
  }, [team.team_id, rosterUrl])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const summaryStats = [
    { label: 'Games', value: teamDetails.games_played ?? 0 },
    { label: 'PPG', value: Number(teamDetails.ppg || 0).toFixed(1) },
    { label: 'RPG', value: Number(teamDetails.rpg || 0).toFixed(1) },
    { label: 'APG', value: Number(teamDetails.apg || 0).toFixed(1) },
    { label: 'FG%', value: `${Number(teamDetails.fg_pct || 0).toFixed(1)}%` },
  ]

  return (
    <div
      className="team-roster-backdrop"
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <section
        className="team-roster-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="team-roster-title"
      >
        <header className="team-roster-header">
          <button type="button" onClick={onClose} aria-label="Close team roster">×</button>
          <div className="team-roster-eyebrow">{teamDetails.division || 'Open'} Division · Season Leaders</div>
          <h2 id="team-roster-title">{teamDetails.team_name}</h2>
          <div className="team-roster-summary">
            {summaryStats.map((item) => (
              <div key={item.label} title={playerStatDescriptions[item.label]}>
                <strong>{item.value}</strong>
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        </header>

        <div className="team-roster-content">
          <div className="team-roster-title-row">
            <h3>Current Roster</h3>
            {!loading && !errorMessage && <span>{roster.length} verified players</span>}
          </div>
          {loading ? (
            <div className="team-roster-message">Loading roster...</div>
          ) : errorMessage ? (
            <div className="team-roster-message error" role="alert">{errorMessage}</div>
          ) : roster.length === 0 ? (
            <div className="team-roster-message">No verified players are registered for this team.</div>
          ) : (
            <div className="team-roster-table-scroll">
              <table className="team-roster-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Position</th>
                    {rosterStats.map((stat) => <th key={stat.key} title={playerStatDescriptions[stat.label]}>{stat.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {roster.map((player) => (
                    <tr key={player.player_id}>
                      <td>
                        <div className="team-roster-player">
                          <span>{player.jersey_number ? `#${player.jersey_number}` : '—'}</span>
                          <strong>{player.name}</strong>
                        </div>
                      </td>
                      <td>{player.position || '—'}</td>
                      {rosterStats.map((stat) => (
                        <td key={stat.key} title={playerStatDescriptions[stat.label]}>
                          {formatStat(player, stat)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="team-roster-note">
            Player averages and shooting percentages use completed games and confirmed canceled games.
          </div>
        </div>
      </section>
    </div>
  )
}
