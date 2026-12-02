const assert = require('assert')
const { renderReportPdf } = require('../services/reportPdf')

const league = {
  name: 'Example League',
  season: '2026',
  status: 'active',
  format: 'round_robin',
}
const totals = {
  points: 18,
  field_goals_made: 7,
  field_goals_attempted: 14,
  three_pointers_made: 2,
  three_pointers_attempted: 5,
  free_throws_made: 2,
  free_throws_attempted: 3,
  offensive_rebounds: 1,
  defensive_rebounds: 4,
  rebounds: 5,
  assists: 3,
  turnovers: 2,
  steals: 1,
  blocks: 0,
  fouls: 2,
}
const player = {
  player_id: 1,
  name: 'Sample Player',
  jersey_number: 4,
  position: 'Guard',
  team_id: 1,
  team_name: 'Sample Team',
  division: 'Open',
  games_played: 1,
  appearances: 1,
  double_doubles: 0,
  triple_doubles: 0,
  totals,
  averages: {
    ...totals,
    fg_pct: 50,
    three_pct: 40,
    ft_pct: 66.7,
  },
  ppg: 18,
  rpg: 5,
  apg: 3,
  spg: 1,
  bpg: 0,
  topg: 2,
  pfpg: 2,
  fg_pct: 50,
  three_pct: 40,
  ft_pct: 66.7,
}
const game = {
  game_id: 1,
  scheduled_time: new Date('2026-01-01T10:00:00Z'),
  status: 'completed',
  home_team_id: 1,
  away_team_id: 2,
  home_team_name: 'Sample Team',
  away_team_name: 'Other Team',
  home_score: 70,
  away_score: 65,
  home_team: 'Sample Team',
  away_team: 'Other Team',
  opponent: 'Other Team',
  result: 'W 70-65',
  played: 1,
  ...totals,
}

const reports = [
  ['league-overview', {
    summary: {
      total_teams: 1,
      total_players: 1,
      total_games: 1,
      statusCounts: { completed: 1, upcoming: 0, live: 0, halftime: 0, forfeited: 0, canceled: 0 },
    },
    teams: [{ team_name: 'Sample Team', division: 'Open', roster_size: 1 }],
  }],
  ['standings', {
    standings: [{
      team_name: 'Sample Team', wins: 1, losses: 0, games_played: 1,
      points_for: 70, points_against: 65, point_diff: 5, win_pct: 1, avg_points: 70,
    }],
    completedGames: 1,
  }],
  ['player-statistics', { players: [player], leaders: [player, player, player, player, player] }],
  ['player-summary', { player, games: [game] }],
  ['player-box-score', { player, games: [game] }],
  ['team-report', {
    team: { team_name: 'Sample Team', division: 'Open' },
    record: { games_played: 1, wins: 1, losses: 0, points_for: 70, points_against: 65, point_diff: 5 },
    players: [player],
  }],
  ['schedule-results', {
    games: Array.from({ length: 60 }, (_, index) => ({ ...game, game_id: index + 1 })),
    statusCounts: { completed: 60, upcoming: 0, live: 0, halftime: 0, forfeited: 0, canceled: 0 },
    totalGames: 60,
  }],
  ['game-box-score', {
    game: { ...game, home_score: 70, away_score: 65 },
    players: [{ ...player, ...totals, fg_pct: 50, three_pct: 40, ft_pct: 66.7 }],
  }],
  ['bracket-summary', { games: [{ ...game, bracket_round: 1, bracket_slot: 1, bracket_stage: 'final', winner_team: 'Sample Team' }] }],
]

async function main() {
  for (const [type, data] of reports) {
    const pdf = await renderReportPdf({
      type,
      title: 'Test Report',
      league,
      period: 'Season to date',
      scope: 'Test data',
      generatedAt: '2026-01-01 10:00 UTC',
      data,
    })
    assert(pdf.subarray(0, 5).equals(Buffer.from('%PDF-')), `${type} must produce a PDF`)
    const contents = pdf.toString('latin1')
    assert(contents.includes('/Encrypt'), `${type} PDF must include permissions encryption`)
    assert(contents.includes('/AESV3'), `${type} PDF must use AES-256 encryption`)
    assert(!contents.includes('/AcroForm'), `${type} PDF must not contain editable form fields`)
    assert(contents.includes('%%EOF'), `${type} PDF must be complete`)
    if (type === 'player-statistics') {
      assert((contents.match(/\/Type \/Page\b/g) || []).length === 1,
        'compact category leaders and averages should fit on one page')
    }
    if (type === 'schedule-results') {
      assert((contents.match(/\/Type \/Page\b/g) || []).length > 1, 'long reports must paginate')
    }
  }
  console.log(`Generated and validated ${reports.length} static report PDFs.`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
