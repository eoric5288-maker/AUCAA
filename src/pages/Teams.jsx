import { useEffect, useState } from 'react'
import axios from 'axios'
import TeamRosterDialog from '../components/TeamRosterDialog'
import './Teams.css'

const leaderCategories = [
  { key: 'ppg', label: 'Points Per Game' },
  { key: 'rpg', label: 'Rebounds Per Game' },
  { key: 'apg', label: 'Assists Per Game' },
  { key: 'bpg', label: 'Blocks Per Game' },
  { key: 'spg', label: 'Steals Per Game' },
  { key: 'fg_pct', label: 'Field Goal Percentage', percent: true },
  { key: 'three_pm', label: 'Three Pointers Made', integer: true },
  { key: 'three_pct', label: 'Three Point Percentage', percent: true },
  { key: 'ft_pct', label: 'Free Throw Percentage', percent: true },
]

function formatLeaderValue(team, category) {
  const value = Number(team[category.key] || 0)
  if (category.percent) return `${value.toFixed(1)}%`
  if (category.integer) return Math.round(value)
  return value.toFixed(1)
}

function LeaderCard({ category, teams, onSelect }) {
  const rankedTeams = [...teams]
    .sort((a, b) => Number(b[category.key] || 0) - Number(a[category.key] || 0)
      || a.team_name.localeCompare(b.team_name))
    .slice(0, 5)

  return (
    <section className="team-leader-card">
      <h3>{category.label}</h3>
      {rankedTeams.length === 0 ? (
        <div className="team-leader-empty">No completed game stats yet.</div>
      ) : (
        <div className="team-leader-list">
          {rankedTeams.map((team, index) => (
            <button
              type="button"
              className="team-leader-entry"
              key={team.team_id}
              onClick={() => onSelect(team)}
              aria-label={`View ${team.team_name} roster`}
            >
              <span className="team-leader-rank">{String(index + 1).padStart(2, '0')}</span>
              <span className="team-leader-name">
                <strong>{team.team_name}</strong>
                <small>{team.division || 'Open'} Division</small>
              </span>
              <span className="team-leader-value">{formatLeaderValue(team, category)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

export default function Teams() {
  const [teams, setTeams] = useState([])
  const [teamLeaders, setTeamLeaders] = useState([])
  const [leagues, setLeagues] = useState([])
  const [selectedLeague, setSelectedLeague] = useState('')
  const [loadingLeagues, setLoadingLeagues] = useState(true)
  const [loadingTeams, setLoadingTeams] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [selectedTeam, setSelectedTeam] = useState(null)

  useEffect(() => {
    let active = true
    const loadLeagues = async () => {
      try {
        const { data } = await axios.get('/api/leagues')
        if (!active) return
        const leagueList = Array.isArray(data) ? data : []
        setLeagues(leagueList)
        const preferred = leagueList.find((league) => league.status === 'active')
          || leagueList.find((league) => league.status === 'upcoming')
          || leagueList[0]
        if (preferred) setSelectedLeague(String(preferred.league_id))
      } catch (error) {
        if (active) {
          setErrorMessage(error.response?.data?.message || 'Failed to load leagues.')
        }
      } finally {
        if (active) setLoadingLeagues(false)
      }
    }

    loadLeagues()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!selectedLeague) {
      setTeams([])
      setTeamLeaders([])
      setLoadingTeams(false)
      return undefined
    }

    let active = true
    const loadLeagueTeams = async () => {
      setLoadingTeams(true)
      setErrorMessage('')
      try {
        const [teamResponse, leaderResponse] = await Promise.all([
          axios.get(`/api/teams?league_id=${selectedLeague}`),
          axios.get(`/api/teams/leaders/${selectedLeague}`),
        ])
        if (!active) return
        const loadedTeams = Array.isArray(teamResponse.data) ? teamResponse.data : []
        const loadedLeaders = Array.isArray(leaderResponse.data) ? leaderResponse.data : []
        setTeams(loadedTeams)
        setTeamLeaders(loadedLeaders)
      } catch (error) {
        if (active) {
          setTeams([])
          setTeamLeaders([])
          setErrorMessage(error.response?.data?.message || 'Failed to load teams and season leaders.')
        }
      } finally {
        if (active) setLoadingTeams(false)
      }
    }

    loadLeagueTeams()
    return () => { active = false }
  }, [selectedLeague])

  const leaderById = new Map(teamLeaders.map((team) => [String(team.team_id), team]))
  const openTeam = (team) => {
    setSelectedTeam({
      ...team,
      ...(leaderById.get(String(team.team_id)) || {}),
    })
  }
  const selectedLeagueName = leagues.find(
    (league) => Number(league.league_id) === Number(selectedLeague)
  )?.name

  return (
    <main className="teams-page">
      <header className="teams-page-header">
        <div>
          <div className="teams-page-eyebrow">League statistics</div>
          <h1>Teams</h1>
          <p>{selectedLeagueName || (loadingLeagues ? 'Loading leagues...' : 'Select a league to view its teams.')}</p>
        </div>
        <label className="teams-league-select">
          <span>League</span>
          <select
            value={selectedLeague}
            onChange={(event) => setSelectedLeague(event.target.value)}
            disabled={loadingLeagues || leagues.length === 0}
          >
            {leagues.length === 0 && <option value="">No leagues available</option>}
            {leagues.map((league) => (
              <option key={league.league_id} value={String(league.league_id)}>
                {league.name}{league.status ? ` (${league.status})` : ''}
              </option>
            ))}
          </select>
        </label>
      </header>

      {errorMessage && <div className="teams-error" role="alert">{errorMessage}</div>}

      <section className="teams-section">
        <div className="teams-section-heading">
          <div>
            <div className="teams-section-eyebrow">Season Leaders</div>
            <h2>Top Performing Teams</h2>
          </div>
          {teamLeaders.length > 0 && (
            <span className="teams-section-caption">Click a team to view its roster and stats</span>
          )}
        </div>
        {loadingLeagues || loadingTeams ? (
          <div className="teams-state">Loading team statistics...</div>
        ) : teamLeaders.length === 0 ? (
          <div className="teams-state">Team leaders will appear after games have been completed.</div>
        ) : (
          <div className="team-leader-grid">
            {leaderCategories.map((category) => (
              <LeaderCard
                key={category.key}
                category={category}
                teams={teamLeaders}
                onSelect={openTeam}
              />
            ))}
          </div>
        )}
      </section>

      <section className="teams-section">
        <div className="teams-section-heading">
          <div>
            <div className="teams-section-eyebrow">League Directory</div>
            <h2>All Teams</h2>
          </div>
          {!loadingTeams && <span className="teams-section-caption">{teams.length} teams</span>}
        </div>
        {loadingLeagues || loadingTeams ? (
          <div className="teams-state">Loading teams...</div>
        ) : teams.length === 0 ? (
          <div className="teams-state">No teams are registered in this league yet.</div>
        ) : (
          <div className="team-directory-grid">
            {teams.map((team) => {
              const stats = leaderById.get(String(team.team_id))
              return (
                <button
                  type="button"
                  className="team-directory-card"
                  key={team.team_id}
                  onClick={() => openTeam(team)}
                >
                  <span className="team-directory-mark" aria-hidden="true">
                    {(team.team_name || 'T').trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="team-directory-info">
                    <strong>{team.team_name}</strong>
                    <small>{team.division || 'Open'} Division</small>
                  </span>
                  <span className="team-directory-stat">
                    <strong>{stats ? Number(stats.ppg || 0).toFixed(1) : '—'}</strong>
                    <small>PPG</small>
                  </span>
                  <span className="team-directory-arrow" aria-hidden="true">›</span>
                </button>
              )
            })}
          </div>
        )}
      </section>

      {selectedTeam && (
        <TeamRosterDialog team={selectedTeam} onClose={() => setSelectedTeam(null)} />
      )}
    </main>
  )
}
