const pairKey = (teamA, teamB) => [Number(teamA), Number(teamB)].sort((a, b) => a - b).join(':')

export default function RoundRobinGrid({ teams, games, onTeamClick, onGameClick }) {
  const gameByPair = new Map(
    games.map(game => [pairKey(game.home_team_id, game.away_team_id), game])
  )

  const cellContent = (team, game) => {
    if (!game) return { label: 'No game', detail: '', state: 'empty' }

    const isHome = Number(game.home_team_id) === Number(team.team_id)
    const ownScore = isHome ? game.home_score : game.away_score
    const opponentScore = isHome ? game.away_score : game.home_score
    const isFinal = game.status === 'completed' || game.status === 'forfeited'
    const isLive = game.status === 'live' || game.status === 'halftime'

    if (isFinal) {
      const result = Number(ownScore) > Number(opponentScore)
        ? 'W'
        : Number(ownScore) < Number(opponentScore) ? 'L' : 'D'
      return { label: `${ownScore} - ${opponentScore}`, detail: result, state: result.toLowerCase() }
    }

    if (isLive) {
      return {
        label: `${ownScore} - ${opponentScore}`,
        detail: game.status === 'halftime' ? 'Halftime' : 'Live',
        state: 'live',
      }
    }

    return {
      label: `Round ${game.bracket_round}`,
      detail: `Game ${game.game_id}`,
      state: 'upcoming',
    }
  }

  if (!teams.length) {
    return <div style={{ padding: 20, color: 'var(--text-muted)' }}>No teams are included in this schedule.</div>
  }

  return (
    <div style={{ overflow: 'auto', maxWidth: '100%' }}>
      <div style={{ color: 'var(--text-muted)', fontSize: 12, margin: '0 0 10px' }}>
        Each team plays every other team once. {games.length} games across {Math.max(...games.map(game => Number(game.bracket_round) || 0), 0)} rounds.
      </div>
      <table aria-label="Round-robin tournament results grid" style={{ borderCollapse: 'collapse', minWidth: 'max-content' }}>
        <thead>
          <tr>
            <th style={{ ...headerStyle, left: 0, minWidth: 150, position: 'sticky', zIndex: 2, textAlign: 'left' }}>Team</th>
            {teams.map(team => (
              <th key={team.team_id} title={team.team_name} style={headerStyle}>
                <button
                  type="button"
                  onClick={() => onTeamClick?.(team.team_id, team.team_name)}
                  aria-label={`View ${team.team_name} stats`}
                  style={teamLinkStyle}
                >
                  {team.team_name}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {teams.map(team => (
            <tr key={team.team_id}>
              <th scope="row" style={{ ...headerStyle, left: 0, position: 'sticky', zIndex: 1, textAlign: 'left' }}>
                <button
                  type="button"
                  onClick={() => onTeamClick?.(team.team_id, team.team_name)}
                  aria-label={`View ${team.team_name} stats`}
                  style={teamLinkStyle}
                >
                  {team.team_name}
                </button>
              </th>
              {teams.map(opponent => {
                if (Number(team.team_id) === Number(opponent.team_id)) {
                  return <td key={opponent.team_id} aria-label={`${team.team_name} versus itself`} style={diagonalStyle} />
                }

                const game = gameByPair.get(pairKey(team.team_id, opponent.team_id))
                const cell = cellContent(team, game)
                return (
                  <td key={opponent.team_id} style={{ ...cellStyle, ...stateStyles[cell.state], padding: 0 }}>
                    {game ? (
                      <button
                        type="button"
                        title={`${team.team_name} vs ${opponent.team_name} - ${game.status}`}
                        aria-label={`View game stats: ${team.team_name} versus ${opponent.team_name}`}
                        onClick={() => onGameClick?.(game)}
                        style={{ ...gameCellButtonStyle, ...stateStyles[cell.state] }}
                      >
                        <span style={{ display: 'block', fontWeight: 700 }}>{cell.label}</span>
                        <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>{cell.detail}</span>
                      </button>
                    ) : (
                      <>
                        <span style={{ display: 'block', fontWeight: 700 }}>{cell.label}</span>
                        <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>{cell.detail}</span>
                      </>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const teamLinkStyle = {
  padding: 0,
  border: 0,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'inherit',
  cursor: 'pointer',
}

const headerStyle = {
  background: 'var(--bg-panel)',
  border: '1px solid var(--border)',
  color: 'var(--text)',
  fontSize: 11,
  maxWidth: 110,
  minWidth: 82,
  padding: '8px 6px',
  textAlign: 'center',
  whiteSpace: 'normal',
  wordBreak: 'break-word',
}

const cellStyle = {
  border: '1px solid var(--border)',
  color: 'var(--text)',
  fontSize: 11,
  height: 48,
  minWidth: 82,
  padding: 4,
  textAlign: 'center',
}

const gameCellButtonStyle = {
  display: 'flex',
  width: '100%',
  height: '100%',
  minHeight: 48,
  flexDirection: 'column',
  justifyContent: 'center',
  padding: 4,
  border: 0,
  color: 'inherit',
  font: 'inherit',
  textAlign: 'center',
  cursor: 'pointer',
}

const diagonalStyle = {
  ...cellStyle,
  background: '#0b1220',
}

const stateStyles = {
  empty: { background: 'var(--bg-panel)', color: 'var(--text-muted)' },
  upcoming: { background: 'rgba(148, 163, 184, 0.12)' },
  live: { background: 'rgba(249, 115, 22, 0.18)' },
  w: { background: 'rgba(34, 197, 94, 0.18)' },
  l: { background: 'rgba(239, 68, 68, 0.14)' },
  d: { background: 'rgba(148, 163, 184, 0.18)' },
}
