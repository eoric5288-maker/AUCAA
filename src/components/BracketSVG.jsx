import React from 'react'

const roundNameMap = {
  1: ['Final'],
  2: ['Semifinals', 'Final'],
  3: ['Quarterfinals', 'Semifinals', 'Final'],
  4: ['Round of 16', 'Quarterfinals', 'Semifinals', 'Final'],
  5: ['Round of 32', 'Round of 16', 'Quarterfinals', 'Semifinals', 'Final'],
}

const teamNameMeasureContext = typeof document === 'undefined'
  ? null
  : document.createElement('canvas').getContext('2d')

function fitTeamName(name, maxWidth) {
  const fullName = name || 'TBD'
  if (!teamNameMeasureContext) return fullName

  teamNameMeasureContext.font = '700 14px Inter, sans-serif'
  if (teamNameMeasureContext.measureText(fullName).width <= maxWidth) return fullName

  let visibleName = fullName
  while (visibleName.length > 0 && teamNameMeasureContext.measureText(`${visibleName}…`).width > maxWidth) {
    visibleName = visibleName.slice(0, -1)
  }
  return `${visibleName}…`
}

export default function BracketSVG({ games, onTeamClick, onGameClick }) {
  if (!games || games.length === 0) return null

  const preliminaryGames = games.filter(game => Number(game.bracket_round) === 0)
  const mainGames = games.filter(game => Number(game.bracket_round) > 0)
  const roundsMap = {}
  mainGames.forEach(game => {
    const round = Number(game.bracket_round)
    if (!roundsMap[round]) roundsMap[round] = []
    roundsMap[round].push(game)
  })

  const rounds = Object.keys(roundsMap).map(Number).sort((a, b) => a - b)
  if (rounds.length === 0) return null

  const maxRound = Math.max(...rounds)
  const bracketSize = (roundsMap[1]?.length || 2 ** (maxRound - 1)) * 2
  const cardWidth = 220
  const cardHeight = 78
  const columnGap = 58
  const columnDistance = cardWidth + columnGap
  const rowHeight = 96
  const padding = 32
  const hasPreliminary = preliminaryGames.length > 0
  const firstMainColumn = hasPreliminary ? 1 : 0
  const roundLabels = roundNameMap[maxRound] || rounds.map((_, index) => `Round ${index + 1}`)
  const positions = {}
  const destinationSideFor = game => game.next_game_side || (Number(game.bracket_slot) % 2 === 1 ? 'home' : 'away')
  const destinationOffsetFor = side => side === 'home' ? -cardHeight / 2 : cardHeight / 2

  mainGames.forEach(game => {
    const round = Number(game.bracket_round)
    const slot = Number(game.bracket_slot)
    const centerY = padding + (slot - 0.5) * (2 ** round) * rowHeight
    positions[game.game_id] = {
      x: padding + (firstMainColumn + round - 1) * columnDistance,
      y: centerY - cardHeight / 2,
      width: cardWidth,
      height: cardHeight,
      round,
    }
  })

  preliminaryGames.forEach((game, index) => {
    const target = positions[game.next_game_id]
    let centerY
    if (target) {
      centerY = target.y + target.height / 2 + destinationOffsetFor(destinationSideFor(game))
    } else {
      centerY = padding + ((index + 0.5) * bracketSize * rowHeight) / preliminaryGames.length
    }
    positions[game.game_id] = {
      x: padding,
      y: centerY - cardHeight / 2,
      width: cardWidth,
      height: cardHeight,
      round: 0,
    }
  })

  const columnCount = maxRound + firstMainColumn
  const width = Math.max(padding * 2 + (columnCount - 1) * columnDistance + cardWidth, 960)
  const height = Math.max(padding * 2 + bracketSize * rowHeight, 280)
  const lines = games.reduce((result, game) => {
    if (!game.next_game_id) return result
    const from = positions[game.game_id]
    const to = positions[game.next_game_id]
    if (!from || !to) return result

    const x1 = from.x + from.width
    const y1 = from.y + from.height / 2
    const x2 = to.x
    const y2 = to.y + to.height / 2 + destinationOffsetFor(destinationSideFor(game))
    const middleX = x1 + Math.max(18, (x2 - x1) / 2)
    result.push(`M ${x1} ${y1} L ${middleX} ${y1} L ${middleX} ${y2} L ${x2} ${y2}`)
    return result
  }, [])

  return (
    <div style={{ overflow: 'auto' }}>
      <svg
        aria-label={`${bracketSize}-team single-elimination bracket`}
        width={width}
        height={height}
        role="img"
        style={{ display: 'block' }}
      >
        {hasPreliminary && (
          <text
            x={padding + cardWidth / 2}
            y={padding - 10}
            textAnchor="middle"
            style={labelStyle}
          >
            Preliminary
          </text>
        )}

        {rounds.map(round => {
          const x = padding + (firstMainColumn + round - 1) * columnDistance + cardWidth / 2
          return (
            <text key={`label-${round}`} x={x} y={padding - 10} textAnchor="middle" style={labelStyle}>
              {roundLabels[round - 1] || `Round ${round}`}
            </text>
          )
        })}

        {lines.map((path, index) => (
          <path key={`line-${index}`} d={path} fill="none" stroke="#7C88A2" strokeWidth={2} strokeLinecap="round" />
        ))}

        {games.map(game => {
          const position = positions[game.game_id]
          if (!position) return null

          const homeTeamKnown = game.home_team_id !== null && game.home_team_id !== undefined
          const awayTeamKnown = game.away_team_id !== null && game.away_team_id !== undefined
          const homeTeamName = homeTeamKnown ? game.home_team_name || 'TBD' : 'TBD'
          const awayTeamName = awayTeamKnown ? game.away_team_name || 'TBD' : 'TBD'
          const teamNameWidth = position.width - 72
          const completed = game.status === 'completed' || !!game.winner_team_id
          const fill = completed ? '#ffffff' : '#0f172a'
          const stroke = completed ? '#cbd5e1' : '#334155'
          const textColor = completed ? '#0f172a' : '#f8fafc'
          const mutedColor = completed ? '#64748b' : '#94a3b8'
          const gameLabel = position.round === 0
            ? `Preliminary game ${game.bracket_slot}`
            : `${roundLabels[position.round - 1] || `Round ${position.round}`} - Game ${game.bracket_slot}`
          const handleTeamKeyDown = (event, teamId, teamName) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              event.stopPropagation()
              onTeamClick?.(teamId, teamName)
            }
          }
          const handleGameKeyDown = (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              onGameClick?.(game)
            }
          }

          return (
            <g
              key={game.game_id}
              transform={`translate(${position.x}, ${position.y})`}
              role={onGameClick ? 'button' : undefined}
              tabIndex={onGameClick ? 0 : undefined}
              aria-label={onGameClick ? `View game stats: ${game.home_team_name || 'TBD'} versus ${game.away_team_name || 'TBD'}` : undefined}
              onClick={onGameClick ? () => onGameClick(game) : undefined}
              onKeyDown={onGameClick ? handleGameKeyDown : undefined}
              style={{ cursor: onGameClick ? 'pointer' : undefined }}
            >
              <title>{gameLabel}</title>
              <rect
                width={position.width}
                height={position.height}
                rx={14}
                ry={14}
                fill={fill}
                stroke={stroke}
                strokeWidth={1.2}
              />
              <text x={14} y={22} style={{ fontSize: 10, fontWeight: 700, fill: mutedColor, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                {gameLabel}
              </text>
              <text
                x={14}
                y={45}
                role={homeTeamKnown && onTeamClick ? 'link' : undefined}
                tabIndex={homeTeamKnown && onTeamClick ? 0 : undefined}
                aria-label={homeTeamKnown && onTeamClick ? `View ${game.home_team_name || 'team'} stats` : undefined}
                onClick={homeTeamKnown && onTeamClick ? (event) => {
                  event.stopPropagation()
                  onTeamClick(game.home_team_id, game.home_team_name)
                } : undefined}
                onKeyDown={homeTeamKnown && onTeamClick ? (event) => handleTeamKeyDown(event, game.home_team_id, game.home_team_name) : undefined}
                aria-label={homeTeamName}
                style={{ fontSize: 14, fontWeight: 700, fontFamily: 'Inter, sans-serif', fill: textColor, cursor: homeTeamKnown && onTeamClick ? 'pointer' : undefined }}
              >
                <title>{homeTeamName}</title>
                {fitTeamName(homeTeamName, teamNameWidth)}
              </text>
              <text x={position.width - 14} y={45} textAnchor="end" style={{ fontSize: 14, fontWeight: 700, fill: textColor }}>
                {homeTeamKnown ? game.home_score ?? '-' : '-'}
              </text>
              <line x1={14} y1={51} x2={position.width - 14} y2={51} stroke={stroke} strokeWidth={1} opacity={0.3} />
              <text
                x={14}
                y={70}
                role={awayTeamKnown && onTeamClick ? 'link' : undefined}
                tabIndex={awayTeamKnown && onTeamClick ? 0 : undefined}
                aria-label={awayTeamKnown && onTeamClick ? `View ${game.away_team_name || 'team'} stats` : undefined}
                onClick={awayTeamKnown && onTeamClick ? (event) => {
                  event.stopPropagation()
                  onTeamClick(game.away_team_id, game.away_team_name)
                } : undefined}
                onKeyDown={awayTeamKnown && onTeamClick ? (event) => handleTeamKeyDown(event, game.away_team_id, game.away_team_name) : undefined}
                aria-label={awayTeamName}
                style={{ fontSize: 14, fontWeight: 700, fontFamily: 'Inter, sans-serif', fill: textColor, cursor: awayTeamKnown && onTeamClick ? 'pointer' : undefined }}
              >
                <title>{awayTeamName}</title>
                {fitTeamName(awayTeamName, teamNameWidth)}
              </text>
              <text x={position.width - 14} y={70} textAnchor="end" style={{ fontSize: 14, fontWeight: 700, fill: textColor }}>
                {awayTeamKnown ? game.away_score ?? '-' : '-'}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

const labelStyle = {
  fontSize: 12,
  fontWeight: 700,
  fill: '#7c88a2',
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
}
