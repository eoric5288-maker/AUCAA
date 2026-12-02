import { useState, useEffect } from 'react'
import axios from 'axios'
import { useGameSocket } from '../hooks/useSocket'
import { useSocket } from '../hooks/useSocket'

// Right panel: top scorers
function TopScorers({ leagueId }) {
  const [leaders, setLeaders] = useState([])

  useEffect(() => {
    if (!leagueId) return
    axios.get(`/api/players/leaders/${leagueId}?category=points`)
      .then(r => setLeaders(r.data.slice(0, 5)))
      .catch(() => {})
  }, [leagueId])

  return (
    <div>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.8px', marginBottom: 10 }}>
        Top Scorers
      </div>
      {leaders.length === 0 && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>
          No stats yet
        </div>
      )}
      {leaders.map((p, i) => (
        <div key={p.player_id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
          <div style={{
            width: 28, height: 28, borderRadius: '50%',
            background: 'var(--orange-glow)', border: '1px solid var(--orange-dim)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 10, fontWeight: 700, color: 'var(--orange)', flexShrink: 0
          }}>
            {p.name.split(' ').map(n => n[0]).join('').slice(0,2).toUpperCase()}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{p.team_name}</div>
          </div>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--orange)' }}>{p.ppg}</div>
        </div>
      ))}
    </div>
  )
}

// Live game hero card
function HeroGameCard({ game, onSelect }) {
  const [scores, setScores] = useState({ home: game.home_score, away: game.away_score })

  useGameSocket(game.game_id, (data) => {
    setScores({ home: data.homeScore, away: data.awayScore })
  })

  return (
    <div
      className="card"
      role="button"
      tabIndex={0}
      aria-label={`View game details: ${game.home_team_name} versus ${game.away_team_name}`}
      style={{ overflow: 'hidden', cursor: 'pointer' }}
      onClick={() => onSelect(game)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect(game)
        }
      }}
    >
      {/* Screen area */}
      <div style={{
        background: '#0a0c12',
        height: 200,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        position: 'relative', borderBottom: '1px solid var(--border)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, letterSpacing: 1, marginBottom: 4 }}>
              {game.home_team_name}
            </div>
            <div style={{ fontSize: 52, fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
              {scores.home}
            </div>
          </div>
          <div style={{ fontSize: 20, color: 'var(--text-hint)', fontWeight: 300 }}>VS</div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, letterSpacing: 1, marginBottom: 4 }}>
              {game.away_team_name}
            </div>
            <div style={{ fontSize: 52, fontWeight: 700, color: scores.away > scores.home ? 'var(--orange)' : 'var(--text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
              {scores.away}
            </div>
          </div>
        </div>
        {game.live_link ? (
          <a
            href={game.live_link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute', bottom: 10, right: 12,
              fontSize: 13, fontWeight: 600, color: '#fff',
              background: '#ef4444', padding: '8px 12px', borderRadius: 6,
              textDecoration: 'none'
            }}
          >
            Watch Live
          </a>
        ) : (
          <div style={{
            position: 'absolute', bottom: 10, right: 12,
            fontSize: 13, fontWeight: 600, color: 'var(--orange)',
            background: 'rgba(0,0,0,0.5)', padding: '2px 8px', borderRadius: 4
          }}>
            Q{game.current_quarter} · LIVE
          </div>
        )}
      </div>
      {/* Meta */}
      <div style={{ padding: '12px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <span className="badge badge-live"><span className="live-pulse" />LIVE GAME</span>
        </div>
        <div style={{ fontWeight: 600, fontSize: 14 }}>
          {game.home_team_name} vs {game.away_team_name} — Live · Q{game.current_quarter}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
          {game.league_name} · {game.division} Division · {game.venue || 'Legazpi City Sports Complex'}
        </div>
      </div>
    </div>
  )
}

// Small game card
function GameCard({ game, onSelect }) {
  return (
    <div
      className="card-inner"
      role="button"
      tabIndex={0}
      aria-label={`View game details: ${game.home_team_name} versus ${game.away_team_name}`}
      style={{ padding: '10px 12px', cursor: 'pointer' }}
      onClick={() => onSelect(game)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect(game)
        }
      }}
    >
      <div style={{
        height: 80, background: '#12151f', borderRadius: 6, marginBottom: 8,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        position: 'relative', fontSize: 28
      }}>
        <div style={{
          position: 'absolute', bottom: 5, right: 7,
          fontSize: 11, color: '#999', background: 'rgba(0,0,0,0.5)', padding: '1px 5px', borderRadius: 3
        }}>
          {['completed', 'forfeited'].includes(game.status)
            ? `${game.home_score} – ${game.away_score}`
            : ['live', 'halftime'].includes(game.status) ? `Q${game.current_quarter}` : 'Upcoming'}
        </div>
      </div>
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
        {game.home_team_name?.split(' ')[0]} vs {game.away_team_name?.split(' ')[0]}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
        {game.division} · {new Date(game.scheduled_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
      </div>
    </div>
  )
}

export function GameDetailsPopup({ game, onClose }) {
  const [stats, setStats] = useState([])
  const [loadingStats, setLoadingStats] = useState(true)
  const [statsError, setStatsError] = useState('')
  const [currentGame, setCurrentGame] = useState(game)
  const socket = useSocket()

  useEffect(() => {
    setCurrentGame(game)
  }, [game])

  useEffect(() => {
    const loadStats = async () => {
      try {
        const response = await axios.get(`/api/games/${game.game_id}/stats`)
        setStats(response.data)
        setStatsError('')
      } catch (error) {
        console.error('Failed to load game details:', error)
        setStatsError('Unable to load player stats for this game.')
      } finally {
        setLoadingStats(false)
      }
    }

    loadStats()
    const refresh = setInterval(() => {
      if (['live', 'halftime'].includes(currentGame.status)) loadStats()
    }, 5000)
    return () => clearInterval(refresh)
  }, [game.game_id, currentGame.status])

  useEffect(() => {
    const handleScoreUpdate = (data) => {
      if (Number(data.gameId) !== Number(game.game_id)) return
      setCurrentGame((current) => ({
        ...current,
        home_score: data.homeScore,
        away_score: data.awayScore,
        current_quarter: data.currentQuarter ?? current.current_quarter,
      }))
    }
    const handleStatusUpdate = (data) => {
      if (Number(data.gameId) !== Number(game.game_id)) return
      setCurrentGame((current) => ({
        ...current,
        status: data.status || current.status,
        home_score: data.homeScore ?? current.home_score,
        away_score: data.awayScore ?? current.away_score,
      }))
    }
    const handlePlayerStats = (data) => {
      if (Number(data.game_id) === Number(game.game_id)) {
        axios.get(`/api/games/${game.game_id}/stats`)
          .then((response) => setStats(response.data))
          .catch((error) => {
            console.error('Failed to refresh game stats:', error)
            setStatsError('Unable to refresh player stats for this game.')
          })
      }
    }

    socket.on('scoreUpdate', handleScoreUpdate)
    socket.on('statusUpdate', handleStatusUpdate)
    socket.on('playerStatsUpdated', handlePlayerStats)
    return () => {
      socket.off('scoreUpdate', handleScoreUpdate)
      socket.off('statusUpdate', handleStatusUpdate)
      socket.off('playerStatsUpdated', handlePlayerStats)
    }
  }, [socket, game.game_id])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const homeStats = stats.filter((player) => Number(player.team_id) === Number(currentGame.home_team_id))
  const awayStats = stats.filter((player) => Number(player.team_id) === Number(currentGame.away_team_id))
  const formatDate = (value) => {
    if (!value) return 'Date unavailable'
    const date = new Date(value)
    return Number.isNaN(date.valueOf()) ? 'Date unavailable' : date.toLocaleString()
  }
  const statusLabel = currentGame.status === 'live' || currentGame.status === 'halftime'
    ? `${currentGame.status === 'halftime' ? 'Halftime' : 'Live'} · Q${currentGame.current_quarter || 1}`
    : String(currentGame.status || 'scheduled').replace('_', ' ')
  const isPostGame = ['completed', 'forfeited'].includes(currentGame.status) ||
    (currentGame.status === 'canceled' && stats.length > 0)
  const percentage = (made, attempted) => Number(attempted) > 0
    ? `${(Number(made) / Number(attempted) * 100).toFixed(1)}%`
    : '0.0%'
  const teamBoxScore = (teamName, teamStats) => (
    <section key={teamName} style={{ marginTop: 16 }}>
      <h3 style={{ margin: '0 0 8px', color: 'var(--text)', fontSize: 14 }}>{teamName}</h3>
      {teamStats.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: 12, padding: 10 }}>No player stats recorded yet.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1250 }}>
            <thead>
              <tr style={{ textAlign: 'right', color: 'var(--text-muted)', fontSize: 10 }}>
                <th style={{ padding: 8, textAlign: 'left' }}>Player</th>
                <th>GP</th><th>PTS</th><th>FGM/FGA</th><th>FG%</th><th>3PM/3PA</th><th>3P%</th>
                <th>FTM/FTA</th><th>FT%</th><th>OREB</th><th>DREB</th><th>REB</th>
                <th>AST</th><th>TOV</th><th>STL</th><th>BLK</th><th>PF</th>
              </tr>
            </thead>
            <tbody>
              {teamStats.map((player) => (
                <tr key={player.player_id} style={{ borderTop: '1px solid var(--border)', color: 'var(--text)', textAlign: 'right', fontSize: 12 }}>
                  <td style={{ padding: 8, textAlign: 'left' }}>
                    {player.jersey_number ? `#${player.jersey_number} ` : ''}{player.name}
                  </td>
                  <td>{Number(player.played) ? 1 : 0}</td>
                  <td>{player.points}</td>
                  <td>{player.field_goals_made}/{player.field_goals_attempted}</td>
                  <td>{isPostGame ? percentage(player.field_goals_made, player.field_goals_attempted) : '—'}</td>
                  <td>{player.three_pointers_made}/{player.three_pointers_attempted}</td>
                  <td>{isPostGame ? percentage(player.three_pointers_made, player.three_pointers_attempted) : '—'}</td>
                  <td>{player.free_throws_made}/{player.free_throws_attempted}</td>
                  <td>{isPostGame ? percentage(player.free_throws_made, player.free_throws_attempted) : '—'}</td>
                  <td>{player.offensive_rebounds}</td><td>{player.defensive_rebounds}</td><td>{player.rebounds}</td>
                  <td>{player.assists}</td><td>{player.turnovers}</td><td>{player.steals}</td>
                  <td>{player.blocks}</td><td>{player.fouls}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )

  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(2,6,23,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-details-title"
        onClick={(event) => event.stopPropagation()}
        style={{ width: 900, maxWidth: '96vw', maxHeight: '90vh', overflowY: 'auto', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 12, padding: 20, boxShadow: '0 24px 70px rgba(0,0,0,0.55)' }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <h2 id="game-details-title" style={{ margin: 0, color: 'var(--text)', fontSize: 18 }}>
              {currentGame.home_team_name} vs {currentGame.away_team_name}
            </h2>
            <div style={{ marginTop: 6, color: 'var(--text-muted)', fontSize: 12 }}>
              {[currentGame.league_name, currentGame.division && `${currentGame.division} Division`, formatDate(currentGame.scheduled_time)]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close game details" style={{ border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg-panel)', color: 'var(--text)', padding: '6px 10px', cursor: 'pointer' }}>Close</button>
        </div>
        <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 20, color: 'var(--text)', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 16 }}>{currentGame.home_team_name}</strong>
          <strong style={{ fontSize: 32, color: 'var(--orange)' }}>{currentGame.home_score ?? 0} – {currentGame.away_score ?? 0}</strong>
          <strong style={{ fontSize: 16 }}>{currentGame.away_team_name}</strong>
        </div>
        <div style={{ marginTop: 8, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12, textTransform: 'capitalize' }}>
          {statusLabel}{currentGame.venue ? ` · ${currentGame.venue}` : ''}
        </div>
        {currentGame.live_link && (
          <div style={{ marginTop: 12, textAlign: 'center' }}>
            <a href={currentGame.live_link} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--orange)', fontWeight: 700, fontSize: 12 }}>Watch Live</a>
          </div>
        )}
        {loadingStats ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>Loading player stats...</div>
        ) : statsError ? (
          <div role="alert" style={{ marginTop: 18, color: '#ef4444', fontSize: 12 }}>{statsError}</div>
        ) : stats.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>No player stats recorded for this game.</div>
        ) : (
          <>
            {teamBoxScore(currentGame.home_team_name, homeStats)}
            {teamBoxScore(currentGame.away_team_name, awayStats)}
          </>
        )}
      </div>
    </div>
  )
}

// Game progress bar (right panel)
function GameProgress({ game }) {
  const [scores, setScores] = useState({ home: game.home_score, away: game.away_score })
  useGameSocket(game.game_id, (d) => setScores({ home: d.homeScore, away: d.awayScore }))

  const total = scores.home + scores.away || 1
  return (
    <div>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.8px', marginBottom: 10 }}>
        Game Progress
      </div>
      <div style={{ marginBottom: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
          <span>{game.home_team_name?.split(' ')[0]}</span>
          <span style={{ fontWeight: 700, color: 'var(--orange)' }}>{scores.home}</span>
        </div>
        <div style={{ height: 6, background: 'rgba(255,255,255,0.07)', borderRadius: 3, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${(scores.home / total) * 100}%`, background: 'var(--orange)', borderRadius: 3, transition: 'width 0.4s' }} />
        </div>
      </div>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
          <span>{game.away_team_name?.split(' ')[0]}</span>
          <span style={{ fontWeight: 700, color: 'var(--green)' }}>{scores.away}</span>
        </div>
        <div style={{ height: 6, background: 'rgba(255,255,255,0.07)', borderRadius: 3, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${(scores.away / total) * 100}%`, background: 'var(--green)', borderRadius: 3, transition: 'width 0.4s' }} />
        </div>
      </div>
    </div>
  )
}

// ── Main Highlights Page ─────────────────────────────────────
export default function Highlights() {
  const [games, setGames] = useState([])
  const [loading, setLoading] = useState(true)
  const [highlight, setHighlight] = useState(null)
  const [selectedGame, setSelectedGame] = useState(null)
  const socket = useSocket()

  const loadGames = async () => {
    try {
      const res = await axios.get('/api/games/highlights')
      setGames(res.data)
    } catch (err) {
      console.error('Failed to load games', err)
    } finally {
      setLoading(false)
    }
  }

  const loadHighlight = async () => {
    try {
      const res = await axios.get('/api/highlight')
      setHighlight(res.data)
    } catch (err) {
      console.error('Failed to load highlight', err)
    }
  }

  useEffect(() => {
    loadGames()
    loadHighlight()
    const t = setInterval(loadGames, 5000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const onHighlight = (data) => setHighlight(data)
    const onLive = () => loadGames()
    socket.on('highlightUpdated', onHighlight)
    socket.on('gameLive', onLive)
    socket.on('scheduleUpdated', onLive)
    socket.on('scoreUpdate', onLive)
    socket.on('statusUpdate', onLive)
    return () => {
      socket.off('highlightUpdated', onHighlight)
      socket.off('gameLive', onLive)
      socket.off('scheduleUpdated', onLive)
      socket.off('scoreUpdate', onLive)
      socket.off('statusUpdate', onLive)
    }
  }, [socket])

  const liveGames = games.filter(g => ['live', 'halftime'].includes(g.status))
  const upcomingGames = games.filter(g => g.status === 'upcoming')
  const completedGames = games.filter(g => ['completed', 'forfeited'].includes(g.status))
  const allOther = [...upcomingGames, ...completedGames]
  const featuredGame = liveGames[0]
  const highlightLink = highlight?.link?.trim()
  const leagueId = featuredGame?.league_id || games[0]?.league_id

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      {/* Feed */}
      <div className="feed-area">
        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200, color: 'var(--text-muted)' }}>
            Loading games...
          </div>
        )}

        {/* Hero: featured live game */}
        {/* Highlight cover */}
        {highlight?.image && (
          <div style={{ marginBottom: 16, borderRadius: 16, overflow: 'hidden', border: '1px solid var(--border)' }}>
            <img src={highlight.image} alt={highlight.title || 'Highlight'} style={{ width: '100%', maxHeight: 360, objectFit: 'cover', display: 'block' }} />
          </div>
        )}

        {/* Highlight page link box */}
        {highlightLink && (
          <div style={{ marginBottom: 16, borderRadius: 16, overflow: 'hidden', background: 'linear-gradient(90deg,#111827,#0b1220)', border: '1px solid var(--border)' }}>
            <div style={{ padding: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--orange)' }}>
                  {highlight.title || 'Live Stream'}
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>
                  Click the button to join the highlight broadcast.
                </div>
              </div>
              <a href={highlightLink} target="_blank" rel="noopener noreferrer" style={{ background: '#ef4444', color: '#fff', padding: '10px 16px', borderRadius: 10, fontWeight: 700, textDecoration: 'none' }}>Watch Now</a>
            </div>
          </div>
        )}

        {/* Live game hero card */}
        {featuredGame && (
          <div style={{ marginBottom: 12 }}>
            <HeroGameCard game={featuredGame} onSelect={setSelectedGame} />
          </div>
        )}

        {/* Grid of other games */}
        {allOther.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {allOther.map(g => <GameCard key={g.game_id} game={g} onSelect={setSelectedGame} />)}
          </div>
        )}

        {/* Extra live games beyond the first */}
        {liveGames.slice(1).map(g => (
          <div key={g.game_id} style={{ marginTop: 10 }}>
            <HeroGameCard game={g} onSelect={setSelectedGame} />
          </div>
        ))}

        {!loading && games.length === 0 && (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
            <i className="ti ti-ball-basketball" style={{ fontSize: 40, display: 'block', marginBottom: 12 }} />
            No games available yet.
          </div>
        )}
      </div>

      {/* Right rail */}
      <aside className="right-rail">
        {featuredGame && (
          <div style={{ marginBottom: 16 }}>
            <GameProgress game={featuredGame} />
          </div>
        )}

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14, marginBottom: 16 }}>
          <TopScorers leagueId={leagueId} />
        </div>

      </aside>
      {selectedGame && (
        <GameDetailsPopup game={selectedGame} onClose={() => setSelectedGame(null)} />
      )}
    </div>
  )
}