const MIN_TEAM_COUNT = 2
const MAX_TEAM_COUNT = 32

const validateTeamIds = (teamIds) => {
  if (!Array.isArray(teamIds) || teamIds.length < MIN_TEAM_COUNT || teamIds.length > MAX_TEAM_COUNT) {
    throw new RangeError(`Tournament size must be between ${MIN_TEAM_COUNT} and ${MAX_TEAM_COUNT} teams.`)
  }
  if (new Set(teamIds).size !== teamIds.length) {
    throw new TypeError('Tournament teams must be unique.')
  }
}

const buildSingleEliminationPlan = (teamIds) => {
  validateTeamIds(teamIds)

  const teamCount = teamIds.length
  const bracketSize = 2 ** Math.floor(Math.log2(teamCount))
  const preliminaryCount = teamCount - bracketSize
  const byeCount = bracketSize - preliminaryCount
  const preliminaryBySeed = new Map()
  const games = []

  for (let index = 0; index < preliminaryCount; index += 1) {
    const winnerSeed = byeCount + index + 1
    const game = {
      key: `preliminary-${index + 1}`,
      round: 0,
      slot: index + 1,
      stage: null,
      homeTeamId: teamIds[winnerSeed - 1],
      awayTeamId: teamIds[teamCount - index - 1],
      nextGameKey: null,
      nextGameSide: null,
    }
    preliminaryBySeed.set(winnerSeed, game)
    games.push(game)
  }

  const mainRoundCount = Math.log2(bracketSize)
  for (let round = 1; round <= mainRoundCount; round += 1) {
    const gamesInRound = bracketSize / (2 ** round)
    for (let slot = 1; slot <= gamesInRound; slot += 1) {
      const key = `round-${round}-slot-${slot}`
      const homeSeed = slot
      const awaySeed = bracketSize - slot + 1
      const homePreliminary = round === 1 ? preliminaryBySeed.get(homeSeed) : null
      const awayPreliminary = round === 1 ? preliminaryBySeed.get(awaySeed) : null
      const stageRemaining = mainRoundCount - round + 1
      const stage = stageRemaining === 1
        ? 'final'
        : stageRemaining === 2
          ? 'semifinal'
          : stageRemaining === 3
            ? 'quarterfinal'
            : null

      const game = {
        key,
        round,
        slot,
        stage,
        homeTeamId: round === 1 && homeSeed <= byeCount ? teamIds[homeSeed - 1] : null,
        awayTeamId: round === 1 && awaySeed <= byeCount ? teamIds[awaySeed - 1] : null,
        nextGameKey: round < mainRoundCount ? `round-${round + 1}-slot-${Math.ceil(slot / 2)}` : null,
        nextGameSide: round < mainRoundCount ? (slot % 2 === 1 ? 'home' : 'away') : null,
      }

      if (homePreliminary) {
        homePreliminary.nextGameKey = key
        homePreliminary.nextGameSide = 'home'
      }
      if (awayPreliminary) {
        awayPreliminary.nextGameKey = key
        awayPreliminary.nextGameSide = 'away'
      }
      games.push(game)
    }
  }

  return { teamCount, bracketSize, preliminaryCount, byeCount, games }
}

const buildRoundRobinPlan = (teamIds) => {
  validateTeamIds(teamIds)

  const teams = teamIds.slice()
  if (teams.length % 2 === 1) teams.push(null)

  const roundCount = teams.length - 1
  const gamesPerRound = teams.length / 2
  const schedule = teams.slice()
  const games = []

  for (let round = 1; round <= roundCount; round += 1) {
    let slot = 0
    for (let index = 0; index < gamesPerRound; index += 1) {
      const first = schedule[index]
      const second = schedule[schedule.length - index - 1]
      if (first === null || second === null) continue

      slot += 1
      const swapHomeAway = (round + index) % 2 === 0
      games.push({
        key: `round-${round}-slot-${slot}`,
        round,
        slot,
        stage: null,
        homeTeamId: swapHomeAway ? second : first,
        awayTeamId: swapHomeAway ? first : second,
        nextGameKey: null,
        nextGameSide: null,
      })
    }

    const anchor = schedule[0]
    schedule.splice(1, 0, schedule.pop())
    schedule[0] = anchor
  }

  return { teamCount: teamIds.length, roundCount, games }
}

module.exports = {
  MIN_TEAM_COUNT,
  MAX_TEAM_COUNT,
  buildSingleEliminationPlan,
  buildRoundRobinPlan,
}
