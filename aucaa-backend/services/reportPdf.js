const PDFDocument = require('pdfkit')
const { randomBytes } = require('crypto')

const COLORS = {
  navy: '#152441',
  orange: '#d94b0b',
  text: '#1e293b',
  muted: '#64748b',
  border: '#d9e0ea',
  stripe: '#f1f4f8',
  white: '#ffffff',
  gray: '#94a3b8',
}

const MARGIN = 40
const FOOTER_HEIGHT = 34
const contentWidth = (doc) => doc.page.width - MARGIN * 2
const contentBottom = (doc) => doc.page.height - FOOTER_HEIGHT - 12

const asNumber = (value) => Number(value) || 0
const display = (value, fallback = 'Not recorded') =>
  value === null || value === undefined || value === '' ? fallback : String(value)
const fixed = (value) => asNumber(value).toFixed(1)
const percent = (value) => `${fixed(value)}%`
const dateLabel = (value) => {
  if (!value) return 'TBA'
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('en-US')
}
const timeLabel = (value) => {
  if (!value) return 'TBA'
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
}

function drawHeader(doc, title) {
  doc.rect(0, 0, doc.page.width, 62).fill(COLORS.navy)
  doc.rect(0, 62, doc.page.width, 5).fill(COLORS.orange)
  doc.font('Helvetica-Bold').fontSize(18).fillColor(COLORS.white).text('AUCAA', MARGIN, 22)
  doc.fontSize(11).text(title, MARGIN, 25, {
    width: doc.page.width - MARGIN * 2 - 100,
    align: 'right',
    lineBreak: false,
  })
  doc.fillColor(COLORS.text).font('Helvetica').fontSize(8)
  doc.x = MARGIN
  doc.y = 82
}

function drawMetadata(doc, report) {
  const league = report.league
  const width = contentWidth(doc)
  const columnGap = 16
  const columnWidth = (width - columnGap) / 2
  const rows = [
    [
      `League: ${display(league.name)}`,
      `Season: ${display(league.season)}`,
    ],
    [
      `Status / format: ${display(league.status)} / ${display(league.format)}`,
      `Report period: ${display(report.period)}`,
    ],
    [
      `Generated: ${display(report.generatedAt)}`,
      `Data scope: ${display(report.scope)}`,
    ],
  ]

  doc.font('Helvetica').fontSize(8)
  let y = 82
  rows.forEach((row) => {
    const rowHeight = Math.max(...row.map((line) => doc.heightOfString(line, {
      width: columnWidth,
      lineGap: 0,
    })))

    row.forEach((line, index) => {
      const x = MARGIN + index * (columnWidth + columnGap)
      doc.font('Helvetica').fontSize(8).fillColor(COLORS.text)
        .text(line, x, y, {
          width: columnWidth,
          height: rowHeight,
          ellipsis: true,
          lineGap: 0,
        })
    })
    y += rowHeight + 2
  })

  const dividerY = y
  doc.moveTo(MARGIN, dividerY).lineTo(MARGIN + width, dividerY).strokeColor(COLORS.border).stroke()
  doc.y = dividerY + 10
}

function ensureSpace(doc, height) {
  if (doc.y + height <= contentBottom(doc)) return
  doc.addPage()
  doc.y = 82
}

function drawSectionTitle(doc, title) {
  ensureSpace(doc, 28)
  const titleY = doc.y
  doc.font('Helvetica-Bold').fontSize(10).fillColor(COLORS.orange)
    .text(title.toUpperCase(), MARGIN, titleY, { characterSpacing: 0.6, lineBreak: false })
  doc.y = titleY + 18
}

function drawCards(doc, cards, columns = 3) {
  if (!cards.length) return
  const gap = 9
  const width = contentWidth(doc)
  const cardWidth = (width - gap * (columns - 1)) / columns
  const cardHeight = 48
  const rows = Math.ceil(cards.length / columns)
  const layoutHeight = rows * cardHeight + (rows - 1) * gap
  ensureSpace(doc, layoutHeight + 6)
  const startY = doc.y
  cards.forEach((card, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    const x = MARGIN + column * (cardWidth + gap)
    const y = startY + row * (cardHeight + gap)
    doc.roundedRect(x, y, cardWidth, cardHeight, 5).lineWidth(0.7).strokeColor(COLORS.border).stroke()
    doc.font('Helvetica').fontSize(7).fillColor(COLORS.muted)
      .text(String(card.label).toUpperCase(), x + 9, y + 8, {
        width: cardWidth - 18,
        lineBreak: false,
        ellipsis: true,
      })
    const value = display(card.value, '0')
    let valueFontSize = 15
    doc.font('Helvetica-Bold').fontSize(valueFontSize).fillColor(COLORS.navy)
    while (valueFontSize > 8 && doc.widthOfString(value) > cardWidth - 18) {
      valueFontSize -= 0.5
      doc.fontSize(valueFontSize)
    }
    doc.text(value, x + 9, y + 22, {
      width: cardWidth - 18,
      lineBreak: false,
      ellipsis: true,
    })
  })
  doc.y = startY + layoutHeight + 6
}

function drawTable(doc, headers, rows, options = {}) {
  if (!headers.length) return
  const width = contentWidth(doc)
  const requestedWidths = options.widths || headers.map(() => width / headers.length)
  const requestedWidth = requestedWidths.reduce((total, item) => total + item, 0)
  const widthScale = requestedWidth > width ? width / requestedWidth : 1
  const widths = requestedWidths.map((item) => item * widthScale)
  const fontSize = options.fontSize || 7
  const headerHeight = options.headerHeight || 20
  ensureSpace(doc, headerHeight + 20)
  let x = MARGIN
  const headerY = doc.y
  doc.rect(MARGIN, headerY, width, headerHeight).fill(COLORS.navy)
  headers.forEach((header, index) => {
    doc.font('Helvetica-Bold').fontSize(fontSize).fillColor(COLORS.white)
      .text(String(header), x + 4, headerY + 6, {
        width: Math.max(12, widths[index] - 8),
        height: headerHeight - 8,
        ellipsis: true,
        lineBreak: false,
      })
    x += widths[index]
  })
  doc.y = headerY + headerHeight

  rows.forEach((row, rowIndex) => {
    const cells = headers.map((_, index) => display(row[index], '—'))
    const heights = cells.map((cell, index) => doc.heightOfString(cell, {
      width: Math.max(12, widths[index] - 8),
      font: 'Helvetica',
      fontSize,
      lineGap: 0,
    }))
    const rowHeight = Math.max(18, Math.min(42, Math.max(...heights) + 8))
    if (doc.y + rowHeight > contentBottom(doc)) {
      doc.addPage()
      doc.y = 82
      const repeatedHeaderY = doc.y
      x = MARGIN
      doc.rect(MARGIN, repeatedHeaderY, width, headerHeight).fill(COLORS.navy)
      headers.forEach((header, index) => {
        doc.font('Helvetica-Bold').fontSize(fontSize).fillColor(COLORS.white)
          .text(String(header), x + 4, repeatedHeaderY + 6, {
            width: Math.max(12, widths[index] - 8),
            height: headerHeight - 8,
            ellipsis: true,
            lineBreak: false,
          })
        x += widths[index]
      })
      doc.y = repeatedHeaderY + headerHeight
    }

    const y = doc.y
    doc.rect(MARGIN, y, width, rowHeight)
      .fill(rowIndex % 2 === 0 ? COLORS.white : COLORS.stripe)
    x = MARGIN
    cells.forEach((cell, index) => {
      doc.font('Helvetica').fontSize(fontSize).fillColor(COLORS.text)
        .text(cell, x + 4, y + 4, {
          width: Math.max(12, widths[index] - 8),
          height: rowHeight - 6,
          ellipsis: true,
          lineGap: 0,
        })
      x += widths[index]
    })
    doc.y = y + rowHeight
  })
  doc.y += 10
}

function drawPlayerLineChart(doc, games, player) {
  const boxWidth = (contentWidth(doc) - 12) / 2
  const boxHeight = 170
  ensureSpace(doc, boxHeight + 20)
  const x = MARGIN
  const y = doc.y
  doc.roundedRect(x, y, boxWidth, boxHeight, 5).strokeColor(COLORS.border).stroke()
  doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.text).text('POINTS BY GAME', x + 10, y + 10)

  const chartX = x + 30
  const chartY = y + 35
  const chartWidth = boxWidth - 45
  const chartHeight = 100
  const values = games.filter((game) => asNumber(game.played) > 0).map((game) => asNumber(game.points))
  const max = Math.max(10, ...values, asNumber(player.ppg)) * 1.15
  for (let step = 0; step <= 3; step++) {
    const gridY = chartY + chartHeight * step / 3
    doc.moveTo(chartX, gridY).lineTo(chartX + chartWidth, gridY).lineWidth(0.5).strokeColor(COLORS.border).stroke()
  }
  if (values.length > 1) {
    const point = (index) => ({
      x: chartX + (values.length === 1 ? 0 : index * chartWidth / (values.length - 1)),
      y: chartY + chartHeight - (values[index] / max) * chartHeight,
    })
    for (let index = 0; index < values.length - 1; index++) {
      const current = point(index)
      const next = point(index + 1)
      doc.moveTo(current.x, current.y).lineTo(next.x, next.y).lineWidth(2).strokeColor(COLORS.orange).stroke()
    }
    values.forEach((_, index) => {
      const current = point(index)
      doc.circle(current.x, current.y, 2.5).fill(COLORS.orange)
    })
  } else if (values.length === 1) {
    const chartPointY = chartY + chartHeight - (values[0] / max) * chartHeight
    doc.circle(chartX + chartWidth / 2, chartPointY, 3).fill(COLORS.orange)
  }
  const averageY = chartY + chartHeight - (asNumber(player.ppg) / max) * chartHeight
  doc.moveTo(chartX, averageY).lineTo(chartX + chartWidth, averageY)
    .dash(3, { space: 3 }).lineWidth(1).strokeColor(COLORS.navy).stroke().undash()
  doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted)
    .text(`Season average: ${fixed(player.ppg)}  |  Games shown: ${values.length}`, chartX, chartY + chartHeight + 8)

  const rightX = x + boxWidth + 12
  doc.roundedRect(rightX, y, boxWidth, boxHeight, 5).strokeColor(COLORS.border).stroke()
  doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.text).text('SHOOTING PERCENTAGES', rightX + 10, y + 10)
  const shooting = [
    ['FG%', asNumber(player.fg_pct)],
    ['3P%', asNumber(player.three_pct)],
    ['FT%', asNumber(player.ft_pct)],
  ]
  shooting.forEach(([label, value], index) => {
    const barY = y + 47 + index * 34
    const barX = rightX + 48
    const barWidth = boxWidth - 98
    doc.font('Helvetica-Bold').fontSize(7).fillColor(COLORS.muted).text(label, rightX + 10, barY + 4)
    doc.rect(barX, barY, barWidth, 10).fill(COLORS.stripe)
    doc.rect(barX, barY, barWidth * Math.min(100, Math.max(0, value)) / 100, 10).fill(index === 1 ? COLORS.orange : COLORS.navy)
    doc.font('Helvetica').fontSize(7).fillColor(COLORS.text).text(percent(value), barX + barWidth + 5, barY + 2, { width: 40 })
  })
  doc.y = y + boxHeight + 12
}

function drawPointsBySource(doc, player) {
  const leftWidth = (contentWidth(doc) - 12) / 2
  const boxHeight = 132
  ensureSpace(doc, boxHeight + 18)
  const x = MARGIN
  const y = doc.y
  doc.roundedRect(x, y, leftWidth, boxHeight, 5).strokeColor(COLORS.border).stroke()
  doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.text).text('POINTS BY SOURCE', x + 10, y + 10)

  const twoPointers = Math.max(0, 2 * (asNumber(player.totals.field_goals_made) - asNumber(player.totals.three_pointers_made)))
  const threePointers = 3 * asNumber(player.totals.three_pointers_made)
  const freeThrows = asNumber(player.totals.free_throws_made)
  const total = twoPointers + threePointers + freeThrows
  const segments = [
    ['2-pointers', twoPointers, COLORS.navy],
    ['3-pointers', threePointers, COLORS.orange],
    ['Free throws', freeThrows, COLORS.gray],
  ]
  let barX = x + 14
  const barY = y + 43
  const barWidth = leftWidth - 28
  segments.forEach(([, value, color]) => {
    const width = total ? barWidth * value / total : 0
    if (width > 0) doc.rect(barX, barY, width, 16).fill(color)
    barX += width
  })
  segments.forEach(([label, value, color], index) => {
    const itemY = y + 70 + index * 15
    doc.rect(x + 14, itemY + 1, 7, 7).fill(color)
    doc.font('Helvetica').fontSize(7).fillColor(COLORS.text)
      .text(`${label}: ${value} (${total ? fixed(value * 100 / total) : '0.0'}%)`, x + 27, itemY, { width: leftWidth - 40 })
  })

  const rightX = x + leftWidth + 12
  doc.roundedRect(rightX, y, leftWidth, boxHeight, 5).strokeColor(COLORS.border).stroke()
  doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.text).text('PER-GAME AVERAGES', rightX + 10, y + 10)
  const bars = [
    ['REB', player.rpg],
    ['AST', player.apg],
    ['STL', player.spg],
    ['BLK', player.bpg],
    ['TOV', player.topg],
  ]
  const max = Math.max(1, ...bars.map((item) => asNumber(item[1])))
  bars.forEach(([label, value], index) => {
    const barHeight = 62 * asNumber(value) / max
    const baseY = y + 101
    const barX = rightX + 28 + index * 45
    doc.rect(barX, baseY - barHeight, 22, barHeight).fill(label === 'TOV' ? COLORS.orange : COLORS.navy)
    doc.font('Helvetica').fontSize(6).fillColor(COLORS.muted)
      .text(String(label), barX - 2, baseY + 4, { width: 27, align: 'center' })
    doc.fontSize(6).fillColor(COLORS.text)
      .text(fixed(value), barX - 2, baseY - barHeight - 9, { width: 27, align: 'center' })
  })
  doc.y = y + boxHeight + 12
}

function drawPlayerSummary(doc, report) {
  const { player, games } = report.data
  const titleY = doc.y
  doc.font('Helvetica-Bold').fontSize(17).fillColor(COLORS.navy)
    .text(display(player.name), MARGIN, titleY, { width: contentWidth(doc), lineBreak: false, ellipsis: true })
  doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted)
    .text(`#${display(player.jersey_number, '—')} · ${display(player.position, '—')} · ${display(player.team_name, '—')} · ${display(player.division, '—')}`,
      MARGIN, titleY + 22, { width: contentWidth(doc), lineBreak: false, ellipsis: true })
  doc.y = titleY + 36
  drawSectionTitle(doc, 'Season summary')
  drawCards(doc, [
    { label: 'GP', value: player.games_played },
    { label: 'PPG', value: fixed(player.ppg) },
    { label: 'RPG', value: fixed(player.rpg) },
    { label: 'APG', value: fixed(player.apg) },
    { label: 'SPG', value: fixed(player.spg) },
    { label: 'BPG', value: fixed(player.bpg) },
  ], 6)
  drawSectionTitle(doc, 'Performance charts')
  drawPlayerLineChart(doc, games, player)
  drawPointsBySource(doc, player)
  drawSectionTitle(doc, 'Season totals and averages')
  const keys = ['PTS', 'FGM', 'FGA', 'FG%', '3PM', '3PA', '3P%', 'FTM', 'FTA', 'FT%', 'OREB', 'DREB', 'REB', 'AST', 'TOV', 'STL', 'BLK', 'PF']
  const totalKeys = ['points', 'field_goals_made', 'field_goals_attempted', 'fg_pct', 'three_pointers_made', 'three_pointers_attempted',
    'three_pct', 'free_throws_made', 'free_throws_attempted', 'ft_pct', 'offensive_rebounds', 'defensive_rebounds',
    'rebounds', 'assists', 'turnovers', 'steals', 'blocks', 'fouls']
  const tableRows = ['Total', 'Per game'].map((label) => [
    label,
    ...totalKeys.map((key) => key.endsWith('_pct')
      ? percent(player.averages[key])
      : fixed(label === 'Total' ? player.totals[key] : player.averages[key])),
  ])
  const width = contentWidth(doc)
  drawTable(doc, ['', ...keys], tableRows, { fontSize: 5.6, widths: [54, ...keys.map(() => (width - 54) / keys.length)] })
}

function drawPlayerBoxScore(doc, report) {
  const { player, games } = report.data
  const titleY = doc.y
  doc.font('Helvetica-Bold').fontSize(17).fillColor(COLORS.navy)
    .text(display(player.name), MARGIN, titleY, { width: contentWidth(doc), lineBreak: false, ellipsis: true })
  doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted)
    .text(`#${display(player.jersey_number, '—')} · ${display(player.team_name, '—')}`,
      MARGIN, titleY + 22, { width: contentWidth(doc), lineBreak: false, ellipsis: true })
  doc.y = titleY + 36
  drawSectionTitle(doc, 'Season totals and averages')
  const fields = [
    ['PTS', 'points'], ['FGM', 'field_goals_made'], ['FGA', 'field_goals_attempted'], ['FG%', 'fg_pct'],
    ['3PM', 'three_pointers_made'], ['3PA', 'three_pointers_attempted'], ['3P%', 'three_pct'],
    ['FTM', 'free_throws_made'], ['FTA', 'free_throws_attempted'], ['FT%', 'ft_pct'],
    ['OREB', 'offensive_rebounds'], ['DREB', 'defensive_rebounds'], ['REB', 'rebounds'], ['AST', 'assists'],
    ['TOV', 'turnovers'], ['STL', 'steals'], ['BLK', 'blocks'], ['PF', 'fouls'],
  ]
  const totals = ['Total', ...fields.map(([, key]) => key.endsWith('_pct') ? percent(player.averages[key]) : fixed(player.totals[key]))]
  const averages = ['Per game', ...fields.map(([, key]) => key.endsWith('_pct') ? percent(player.averages[key]) : fixed(player.averages[key]))]
  drawTable(doc, ['', ...fields.map(([label]) => label)], [totals, averages], {
    fontSize: 5.6,
    widths: [54, ...fields.map(() => (contentWidth(doc) - 54) / fields.length)],
  })
  drawCards(doc, [
    { label: 'Games played', value: player.games_played },
    { label: 'Appearances', value: player.appearances },
    { label: 'Double-doubles', value: player.double_doubles },
    { label: 'Triple-doubles', value: player.triple_doubles },
  ], 4)
  drawSectionTitle(doc, 'Game log')
  const rows = games.filter((game) => asNumber(game.played) > 0).map((game) => [
    dateLabel(game.scheduled_time), game.opponent, game.result,
    game.points, `${game.field_goals_made}/${game.field_goals_attempted}`,
    `${game.three_pointers_made}/${game.three_pointers_attempted}`,
    `${game.free_throws_made}/${game.free_throws_attempted}`,
    game.rebounds, game.assists, game.steals, game.blocks, game.turnovers, game.fouls,
  ])
  drawTable(doc, ['DATE', 'OPPONENT', 'RESULT', 'PTS', 'FG', '3P', 'FT', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'PF'], rows, {
    fontSize: 6.2,
    widths: [56, 89, 64, 34, 45, 45, 42, 34, 34, 34, 34, 34, 30],
  })
}

function drawLeagueOverview(doc, report) {
  const { summary, teams } = report.data
  drawSectionTitle(doc, 'Summary')
  drawCards(doc, [
    { label: 'Teams', value: summary.total_teams },
    { label: 'Verified players', value: summary.total_players },
    { label: 'Games', value: summary.total_games },
    { label: 'Completed', value: summary.statusCounts.completed },
    { label: 'Upcoming', value: summary.statusCounts.upcoming },
    { label: 'Live / halftime', value: summary.statusCounts.live + summary.statusCounts.halftime },
  ], 3)
  drawSectionTitle(doc, 'Games by status')
  const statusLabels = ['completed', 'upcoming', 'live', 'halftime', 'forfeited', 'canceled']
  const statusRows = statusLabels.map((status) => {
    const count = summary.statusCounts[status] || 0
    return [status === 'live' || status === 'halftime' ? `${status[0].toUpperCase()}${status.slice(1)}` : status[0].toUpperCase() + status.slice(1),
      count, summary.total_games ? percent(count * 100 / summary.total_games) : '0.0%']
  })
  statusRows.push(['Total', summary.total_games, summary.total_games ? '100.0%' : '0.0%'])
  drawTable(doc, ['STATUS', 'GAMES', 'SHARE OF TOTAL'], statusRows, { widths: [contentWidth(doc) * 0.34, contentWidth(doc) * 0.33, contentWidth(doc) * 0.33] })
  drawSectionTitle(doc, 'Teams in league')
  drawTable(doc, ['TEAM', 'DIVISION', 'ROSTER SIZE'],
    teams.map((team) => [team.team_name, team.division, team.roster_size]),
    { widths: [contentWidth(doc) * 0.48, contentWidth(doc) * 0.32, contentWidth(doc) * 0.2] })
  drawNotes(doc, 'Forfeited and canceled games are separate statuses. Roster sizes include verified players. Status shares use the total games in the selected report period.')
}

function drawStandings(doc, report) {
  const { standings } = report.data
  const leader = standings[0]
  drawSectionTitle(doc, 'Summary')
  drawCards(doc, [
    { label: 'Teams', value: standings.length },
    { label: 'Games completed', value: report.data.completedGames },
    { label: 'Current leader', value: leader ? leader.team_name : '—' },
  ], 3)
  drawSectionTitle(doc, 'League standings')
  drawTable(doc, ['RANK', 'TEAM', 'GP', 'W', 'L', 'WIN %', 'PF', 'PA', 'DIFF', 'AVG PTS'],
    standings.map((team, index) => [
      index + 1, team.team_name, team.games_played, team.wins, team.losses,
      Number(team.win_pct).toFixed(3), team.points_for, team.points_against,
      team.point_diff > 0 ? `+${team.point_diff}` : team.point_diff,
      fixed(team.avg_points),
    ]),
    { fontSize: 7, widths: [35, 205, 48, 42, 42, 60, 55, 55, 55, 65] })
  drawNotes(doc, 'Ranked by wins, point differential, points for, points against (ascending), then team name. GP = wins + losses. Win % = wins / completed games. Avg PTS = points for / GP.')
}

function drawPlayerStatistics(doc, report) {
  const leaderCards = [
    ['POINTS', 'ppg'], ['REBOUNDS', 'rpg'], ['ASSISTS', 'apg'], ['STEALS', 'spg'], ['BLOCKS', 'bpg'],
  ].map(([label, field]) => {
    const winner = [...report.data.players].sort((a, b) => asNumber(b[field]) - asNumber(a[field]))[0]
    return { label, value: winner ? `${winner.name} · ${fixed(winner[field])}` : '—' }
  })
  drawSectionTitle(doc, 'Category leaders')
  drawCards(doc, leaderCards, 3)
  drawSectionTitle(doc, 'Per-game averages')
  drawTable(doc,
    ['#', 'PLAYER', 'TEAM', 'POS', 'GP', 'PPG', 'RPG', 'APG', 'SPG', 'BPG', 'FG%', '3P%', 'FT%', 'TOV', 'PF', 'DD2', 'TD3'],
    report.data.players.map((player, index) => [
      index + 1, player.name, player.team_name, display(player.position, '—'), player.games_played,
      fixed(player.ppg), fixed(player.rpg), fixed(player.apg), fixed(player.spg), fixed(player.bpg),
      percent(player.fg_pct), percent(player.three_pct), percent(player.ft_pct),
      fixed(player.topg), fixed(player.pfpg), player.double_doubles, player.triple_doubles,
    ]),
    { fontSize: 6.2, widths: [26, 105, 78, 42, 32, 38, 38, 38, 38, 38, 44, 44, 44, 38, 34, 33, 33] })
  drawNotes(doc, 'GP = appearances. Shooting percentages use makes / attempts. DD2 and TD3 count games with 10+ in at least two or three of points, rebounds, assists, steals, and blocks.')
}

function drawSchedule(doc, report) {
  const { games, statusCounts, totalGames } = report.data
  drawSectionTitle(doc, 'Summary')
  drawCards(doc, [
    { label: 'Games', value: totalGames },
    { label: 'Completed', value: statusCounts.completed || 0 },
    { label: 'Upcoming', value: statusCounts.upcoming || 0 },
    { label: 'Live / halftime', value: (statusCounts.live || 0) + (statusCounts.halftime || 0) },
  ], 4)
  drawSectionTitle(doc, 'Games')
  drawTable(doc, ['DATE AND TIME', 'HOME', 'SCORE', 'AWAY', 'SCORE', 'VENUE', 'STATUS', 'ROUND / STAGE', 'WINNER'],
    games.map((game) => [
      timeLabel(game.scheduled_time), game.home_team, game.home_score, game.away_team, game.away_score,
      game.venue, game.status, [game.bracket_round ? `R${game.bracket_round}` : '', game.bracket_stage].filter(Boolean).join(' / ') || '—',
      game.winner_team || '—',
    ]),
    { fontSize: 6.2, widths: [90, 92, 40, 92, 40, 88, 59, 76, 80] })
  drawNotes(doc, 'Statuses: upcoming, live, halftime, completed, forfeited, canceled. Scores for live/halftime games are in progress and are not final.')
}

function drawTeamReport(doc, report) {
  const { team, record, players } = report.data
  const titleY = doc.y
  doc.font('Helvetica-Bold').fontSize(17).fillColor(COLORS.navy)
    .text(display(team.team_name), MARGIN, titleY, { width: contentWidth(doc), lineBreak: false, ellipsis: true })
  doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted)
    .text(`${display(team.division, 'Open')} Division · ${display(report.league.name)} · ${display(report.league.season)}`,
      MARGIN, titleY + 22, { width: contentWidth(doc), lineBreak: false, ellipsis: true })
  doc.y = titleY + 36
  drawSectionTitle(doc, 'Team summary')
  drawCards(doc, [
    { label: 'GP', value: record.games_played },
    { label: 'Wins', value: record.wins },
    { label: 'Losses', value: record.losses },
    { label: 'Points for', value: record.points_for },
    { label: 'Points against', value: record.points_against },
    { label: 'Point differential', value: record.point_diff > 0 ? `+${record.point_diff}` : record.point_diff },
  ], 3)
  drawSectionTitle(doc, 'Roster and player averages')
  drawTable(doc,
    ['PLAYER', '#', 'POS', 'GP', 'PPG', 'RPG', 'APG', 'FG%', '3P%', 'FT%', 'TOV', 'STL', 'BLK', 'PF'],
    players.map((player) => [
      player.name, display(player.jersey_number, '—'), display(player.position, '—'), player.games_played,
      fixed(player.ppg), fixed(player.rpg), fixed(player.apg), percent(player.fg_pct), percent(player.three_pct),
      percent(player.ft_pct), fixed(player.topg), fixed(player.spg), fixed(player.bpg), fixed(player.pfpg),
    ]),
    { fontSize: 6.4, widths: [142, 32, 42, 36, 44, 44, 44, 48, 48, 48, 42, 42, 42, 40] })
  drawNotes(doc, 'Team record includes completed games in the selected period. Player statistics include verified players and completed games plus confirmed cancellations.')
}

function drawGameBoxScore(doc, report) {
  const { game, players } = report.data
  const titleY = doc.y
  doc.font('Helvetica-Bold').fontSize(17).fillColor(COLORS.navy)
    .text(`${display(game.home_team)}  ${asNumber(game.home_score)}  -  ${asNumber(game.away_score)}  ${display(game.away_team)}`,
      MARGIN, titleY, { width: contentWidth(doc), lineBreak: false, ellipsis: true })
  doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted)
    .text(`${timeLabel(game.scheduled_time)} · ${display(game.venue, 'Venue not recorded')} · ${display(game.status)}`,
      MARGIN, titleY + 22, { width: contentWidth(doc), lineBreak: false, ellipsis: true })
  doc.y = titleY + 36
  ;[game.home_team_id, game.away_team_id].forEach((teamId) => {
    const teamPlayers = players.filter((player) => Number(player.team_id) === Number(teamId))
    const teamName = teamPlayers[0]?.team_name || (Number(teamId) === Number(game.home_team_id) ? game.home_team : game.away_team)
    drawSectionTitle(doc, teamName)
    drawTable(doc, ['PLAYER', 'GP', 'PTS', 'FGM', 'FGA', 'FG%', '3PM', '3PA', '3P%', 'FTM', 'FTA', 'FT%', 'OREB', 'DREB', 'REB', 'AST', 'TOV', 'STL', 'BLK', 'PF'],
      teamPlayers.map((player) => [
        player.name, asNumber(player.played) ? 1 : 0, player.points, player.field_goals_made, player.field_goals_attempted,
        percent(player.fg_pct), player.three_pointers_made, player.three_pointers_attempted, percent(player.three_pct),
        player.free_throws_made, player.free_throws_attempted, percent(player.ft_pct), player.offensive_rebounds,
        player.defensive_rebounds, player.rebounds, player.assists, player.turnovers, player.steals, player.blocks, player.fouls,
      ]),
      { fontSize: 5.2, widths: [95, 25, 30, 30, 30, 37, 30, 30, 37, 30, 30, 37, 32, 32, 32, 30, 30, 30, 30, 28] })
  })
  drawNotes(doc, 'All player box-score values are recorded per game. Shooting percentages are makes / attempts; a zero-attempt percentage is printed as 0.0%.')
}

function drawBracket(doc, report) {
  const games = report.data.games
  drawSectionTitle(doc, 'Tournament progression')
  drawCards(doc, [
    { label: 'Bracket games', value: games.length },
    { label: 'Completed', value: games.filter((game) => game.status === 'completed').length },
    { label: 'Rounds', value: new Set(games.map((game) => game.bracket_round).filter(Boolean)).size },
  ], 3)
  drawTable(doc, ['ROUND', 'SLOT', 'STAGE', 'HOME', 'SCORE', 'AWAY', 'SCORE', 'STATUS', 'WINNER'],
    games.map((game) => [
      game.bracket_round || '—', game.bracket_slot || '—', game.bracket_stage || '—',
      game.home_team || 'TBD', game.home_score, game.away_team || 'TBD', game.away_score, game.status, game.winner_team || '—',
    ]),
    { fontSize: 6.4, widths: [44, 40, 76, 122, 42, 122, 42, 65, 110] })
  if (!games.length) drawNotes(doc, 'No active bracket games are available for this league.')
}

function drawNotes(doc, text) {
  drawSectionTitle(doc, 'Notes')
  ensureSpace(doc, 30)
  const notesY = doc.y
  doc.font('Helvetica').fontSize(7).fillColor(COLORS.muted)
    .text(text, MARGIN, notesY, { width: contentWidth(doc), lineGap: 2 })
  const notesHeight = doc.heightOfString(text, { width: contentWidth(doc), lineGap: 2 })
  doc.y = notesY + notesHeight + 6
}

const renderers = {
  'league-overview': drawLeagueOverview,
  standings: drawStandings,
  'player-statistics': drawPlayerStatistics,
  'player-summary': drawPlayerSummary,
  'player-box-score': drawPlayerBoxScore,
  'team-report': drawTeamReport,
  'schedule-results': drawSchedule,
  'game-box-score': drawGameBoxScore,
  'bracket-summary': drawBracket,
}

function renderReportPdf(report) {
  return new Promise((resolve, reject) => {
    const landscapeTypes = new Set([
      'standings', 'player-statistics', 'player-box-score', 'team-report',
      'schedule-results', 'game-box-score', 'bracket-summary',
    ])
    const doc = new PDFDocument({
      size: 'A4',
      layout: landscapeTypes.has(report.type) ? 'landscape' : 'portrait',
      pdfVersion: '1.7ext3',
      margins: 0,
      bufferPages: true,
      ownerPassword: randomBytes(32).toString('hex'),
      userPassword: '',
      permissions: {
        printing: 'highResolution',
        modifying: false,
        copying: false,
        annotating: false,
        fillingForms: false,
        contentAccessibility: true,
        documentAssembly: false,
      },
      info: {
        Title: report.title,
        Author: 'AUCAA',
        Subject: `${report.league.name} ${report.league.season || ''}`.trim(),
      },
    })
    const chunks = []
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('error', fail)
    doc.on('pageAdded', () => drawHeader(doc, report.title))
    doc.on('end', () => {
      if (settled) return
      settled = true
      resolve(Buffer.concat(chunks))
    })

    try {
      drawHeader(doc, report.title)
      drawMetadata(doc, report)
      const renderer = renderers[report.type]
      if (!renderer) throw new Error('Unsupported report type.')
      renderer(doc, report)

      const range = doc.bufferedPageRange()
      for (let index = range.start; index < range.start + range.count; index++) {
        doc.switchToPage(index)
        const pageWidth = doc.page.width
        const pageHeight = doc.page.height
        const width = contentWidth(doc)
        doc.moveTo(MARGIN, pageHeight - FOOTER_HEIGHT).lineTo(pageWidth - MARGIN, pageHeight - FOOTER_HEIGHT)
          .strokeColor(COLORS.border).lineWidth(0.6).stroke()
        doc.font('Helvetica').fontSize(7).fillColor(COLORS.muted)
          .text(`AUCAA · ${display(report.league.name)} · ${display(report.league.season)}`, MARGIN, pageHeight - 24, {
            width: width / 2,
            lineBreak: false,
          })
        doc.text(`Generated ${report.generatedAt} · Page ${index + 1} of ${range.count}`, MARGIN + width / 2,
          pageHeight - 24, { width: width / 2, align: 'right', lineBreak: false })
      }
      doc.end()
    } catch (error) {
      fail(error)
      doc.destroy()
    }
  })
}

module.exports = { renderReportPdf }
