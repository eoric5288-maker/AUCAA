const assert = require('node:assert/strict')
const {
  buildRoundRobinPlan,
  buildSingleEliminationPlan,
} = require('../services/tournamentGeneration')
const { parseLocalDateTime } = require('../services/scheduleDateTime')

assert.equal(parseLocalDateTime('2030-02-28T08:30').mysqlValue, '2030-02-28 08:30:00')
assert.equal(parseLocalDateTime('2030-02-30T08:30'), null)
assert.equal(parseLocalDateTime('2030-02-28T24:00'), null)
assert.equal(parseLocalDateTime('2030-02-28T08:30:00'), null)

for (let teamCount = 2; teamCount <= 32; teamCount += 1) {
  const teamIds = Array.from({ length: teamCount }, (_, index) => index + 1)
  const elimination = buildSingleEliminationPlan(teamIds)
  const preliminaryGames = elimination.games.filter(game => game.round === 0)
  const openingGames = elimination.games.filter(game => game.round === 1)
  const futureGames = elimination.games.filter(game => game.round > 1)
  const openingTeams = [
    ...preliminaryGames.flatMap(game => [game.homeTeamId, game.awayTeamId]),
    ...openingGames.flatMap(game => [game.homeTeamId, game.awayTeamId].filter(Boolean)),
  ]

  assert.equal(elimination.games.length, teamCount - 1)
  assert.equal(preliminaryGames.length, teamCount - elimination.bracketSize)
  assert.equal(openingGames.length, elimination.bracketSize / 2)
  assert.equal(openingTeams.length, teamCount)
  assert.deepEqual(new Set(openingTeams), new Set(teamIds))
  assert.ok(futureGames.every(game => game.homeTeamId === null && game.awayTeamId === null))

  const gameKeys = new Set(elimination.games.map(game => game.key))
  assert.equal(gameKeys.size, elimination.games.length)
  for (const game of elimination.games) {
    if (game.nextGameKey) assert.ok(gameKeys.has(game.nextGameKey))
    assert.equal(Boolean(game.nextGameKey), Boolean(game.nextGameSide))
  }

  const roundRobin = buildRoundRobinPlan(teamIds)
  const matchups = roundRobin.games.map(game => [game.homeTeamId, game.awayTeamId].sort((a, b) => a - b).join(':'))
  const matchesPerTeam = new Map(teamIds.map(teamId => [teamId, 0]))

  assert.equal(roundRobin.games.length, teamCount * (teamCount - 1) / 2)
  assert.equal(new Set(matchups).size, matchups.length)
  for (const game of roundRobin.games) {
    matchesPerTeam.set(game.homeTeamId, matchesPerTeam.get(game.homeTeamId) + 1)
    matchesPerTeam.set(game.awayTeamId, matchesPerTeam.get(game.awayTeamId) + 1)
  }
  assert.ok([...matchesPerTeam.values()].every(count => count === teamCount - 1))

  const gamesByRound = new Map()
  for (const game of roundRobin.games) {
    const teamsInRound = gamesByRound.get(game.round) || new Set()
    assert.ok(!teamsInRound.has(game.homeTeamId))
    assert.ok(!teamsInRound.has(game.awayTeamId))
    teamsInRound.add(game.homeTeamId)
    teamsInRound.add(game.awayTeamId)
    gamesByRound.set(game.round, teamsInRound)
  }
  assert.equal(roundRobin.roundCount, teamCount % 2 === 0 ? teamCount - 1 : teamCount)
}

assert.throws(() => buildSingleEliminationPlan([1]), RangeError)
assert.throws(() => buildSingleEliminationPlan(Array.from({ length: 33 }, (_, index) => index)), RangeError)
assert.throws(() => buildRoundRobinPlan([1, 1]), TypeError)

const nineTeamBracket = buildSingleEliminationPlan(Array.from({ length: 9 }, (_, index) => index + 1))
assert.equal(nineTeamBracket.bracketSize, 8)
assert.equal(nineTeamBracket.preliminaryCount, 1)
assert.equal(nineTeamBracket.byeCount, 7)
assert.deepEqual(
  nineTeamBracket.games.filter(game => game.round === 0).map(game => [game.homeTeamId, game.awayTeamId]),
  [[8, 9]],
)

console.log('Tournament generation logic passed for team counts 2-32.')
