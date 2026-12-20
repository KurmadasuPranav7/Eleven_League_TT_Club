import type {
  HeadToHeadStats,
  Match,
  MatchGameInput,
  Player,
  PlayerCareerStats,
} from '../types/club'

export interface GameValidationResult {
  valid: boolean
  winner: 1 | 2 | null
  error?: string
}

/**
 * Validates a single 11-point table tennis game (first to 11, win by 2).
 */
export function validateGameScore(p1Points: number, p2Points: number): GameValidationResult {
  if (!Number.isInteger(p1Points) || !Number.isInteger(p2Points)) {
    return { valid: false, winner: null, error: 'Scores must be whole numbers.' }
  }
  if (p1Points < 0 || p2Points < 0) {
    return { valid: false, winner: null, error: 'Scores cannot be negative.' }
  }

  const high = Math.max(p1Points, p2Points)
  const low = Math.min(p1Points, p2Points)

  if (high < 11) {
    return { valid: false, winner: null, error: 'Winning score must be at least 11.' }
  }
  if (high - low < 2) {
    return { valid: false, winner: null, error: 'Winner must lead by at least 2 points.' }
  }
  if (high > 11 && high - low !== 2) {
    return {
      valid: false,
      winner: null,
      error: 'Deuce games above 11 must finish with an exact 2-point lead (e.g. 12-10).',
    }
  }

  return {
    valid: true,
    winner: p1Points > p2Points ? 1 : 2,
  }
}

export interface ServeState {
  server: 1 | 2
  isDeuce: boolean
  serveNumber: 1 | 2
  servesPerTurn: 1 | 2
}

/**
 * Returns the default first server for a 0-based game index,
 * alternating each game based on who served first in Game 1.
 */
export function getFirstServerForGame(
  gameIndex: number,
  game1FirstServer: 1 | 2,
): 1 | 2 {
  if (gameIndex % 2 === 0) return game1FirstServer
  return game1FirstServer === 1 ? 2 : 1
}

/**
 * Determines who is currently serving in an 11-point table tennis game.
 * Switches every 2 points during normal play and every 1 point at deuce (10-10+).
 */
export function getServeState(
  p1Points: number,
  p2Points: number,
  firstServer: 1 | 2,
): ServeState {
  const safeP1 = Math.max(0, p1Points)
  const safeP2 = Math.max(0, p2Points)
  const otherServer: 1 | 2 = firstServer === 1 ? 2 : 1
  const isDeuce = safeP1 >= 10 && safeP2 >= 10

  if (isDeuce) {
    const deucePoints = safeP1 + safeP2 - 20
    const server = deucePoints % 2 === 0 ? firstServer : otherServer
    return {
      server,
      isDeuce: true,
      serveNumber: 1,
      servesPerTurn: 1,
    }
  }

  const totalPoints = safeP1 + safeP2
  const turn = Math.floor(totalPoints / 2) % 2
  const server = turn === 0 ? firstServer : otherServer
  return {
    server,
    isDeuce: false,
    serveNumber: ((totalPoints % 2) + 1) as 1 | 2,
    servesPerTurn: 2,
  }
}

export interface MatchProgress {
  neededToWin: number
  p1GamesWon: number
  p2GamesWon: number
  clinchedAtIndex: number | null
  winnerSlot: 1 | 2 | null
  playedGames: MatchGameInput[]
  errors: Array<string | undefined>
}

/**
 * Evaluates a sequence of game scores against a Best-of-N format.
 * Once a player reaches ceil(bestOf / 2) game wins, the match clinches and
 * any trailing games are considered nullified and excluded from playedGames.
 */
export function evaluateMatchGames(
  games: MatchGameInput[],
  bestOf: number,
): MatchProgress {
  const neededToWin = Math.ceil(bestOf / 2)
  let p1GamesWon = 0
  let p2GamesWon = 0
  let clinchedAtIndex: number | null = null
  const playedGames: MatchGameInput[] = []
  const errors: Array<string | undefined> = []

  for (let i = 0; i < bestOf; i++) {
    if (clinchedAtIndex !== null) {
      errors.push(undefined)
      continue
    }

    const game = games[i]
    if (!game) {
      errors.push('Enter score for this game.')
      continue
    }

    const result = validateGameScore(game.player1_points, game.player2_points)
    if (!result.valid || !result.winner) {
      errors.push(result.error)
      continue
    }

    errors.push(undefined)
    playedGames.push({
      player1_points: game.player1_points,
      player2_points: game.player2_points,
    })

    if (result.winner === 1) {
      p1GamesWon += 1
    } else {
      p2GamesWon += 1
    }

    if (p1GamesWon >= neededToWin || p2GamesWon >= neededToWin) {
      clinchedAtIndex = i
    }
  }

  const winnerSlot =
    p1GamesWon >= neededToWin ? 1 : p2GamesWon >= neededToWin ? 2 : null

  return {
    neededToWin,
    p1GamesWon,
    p2GamesWon,
    clinchedAtIndex,
    winnerSlot,
    playedGames,
    errors,
  }
}

/**
 * Returns only the played (non-nullified) games for a stored match,
 * guarding against any legacy/extra rows beyond the clinching point.
 */
export function getPlayedGames(match: Match): Match['games'] {
  const sorted = [...match.games].sort((a, b) => a.game_number - b.game_number)
  const needed = Math.ceil(match.best_of / 2)
  let p1Wins = 0
  let p2Wins = 0
  const result: Match['games'] = []

  for (const game of sorted) {
    if (p1Wins >= needed || p2Wins >= needed) break
    result.push(game)
    if (game.player1_points > game.player2_points) p1Wins += 1
    else if (game.player2_points > game.player1_points) p2Wins += 1
  }

  return result
}

/**
 * Aggregates career leaderboard statistics across all club players and matches.
 */
export function computeLeaderboard(
  players: Player[],
  matches: Match[],
): PlayerCareerStats[] {
  const statsMap = new Map<string, PlayerCareerStats>()

  for (const player of players) {
    statsMap.set(player.id, {
      player,
      matchesPlayed: 0,
      matchesWon: 0,
      matchesLost: 0,
      winRate: 0,
      pointsScored: 0,
      pointsLost: 0,
      pointDiff: 0,
      gamesWon: 0,
      gamesLost: 0,
      oneGameWins: 0,
      threeGameWins: 0,
      fiveGameWins: 0,
      otherFormatWins: 0,
    })
  }

  for (const match of matches) {
    const s1 = statsMap.get(match.player1_id)
    const s2 = statsMap.get(match.player2_id)
    if (!s1 || !s2) continue

    s1.matchesPlayed += 1
    s2.matchesPlayed += 1

    if (match.winner_id === match.player1_id) {
      s1.matchesWon += 1
      s2.matchesLost += 1
      if (match.best_of === 1) s1.oneGameWins += 1
      else if (match.best_of === 3) s1.threeGameWins += 1
      else if (match.best_of === 5) s1.fiveGameWins += 1
      else s1.otherFormatWins += 1
    } else if (match.winner_id === match.player2_id) {
      s2.matchesWon += 1
      s1.matchesLost += 1
      if (match.best_of === 1) s2.oneGameWins += 1
      else if (match.best_of === 3) s2.threeGameWins += 1
      else if (match.best_of === 5) s2.fiveGameWins += 1
      else s2.otherFormatWins += 1
    }

    for (const game of getPlayedGames(match)) {
      s1.pointsScored += game.player1_points
      s1.pointsLost += game.player2_points
      s2.pointsScored += game.player2_points
      s2.pointsLost += game.player1_points

      if (game.player1_points > game.player2_points) {
        s1.gamesWon += 1
        s2.gamesLost += 1
      } else if (game.player2_points > game.player1_points) {
        s2.gamesWon += 1
        s1.gamesLost += 1
      }
    }
  }

  for (const entry of statsMap.values()) {
    entry.pointDiff = entry.pointsScored - entry.pointsLost
    entry.winRate =
      entry.matchesPlayed > 0
        ? (entry.matchesWon / entry.matchesPlayed) * 100
        : 0
  }

  return Array.from(statsMap.values()).sort((a, b) => {
    if (b.matchesWon !== a.matchesWon) return b.matchesWon - a.matchesWon
    if (b.winRate !== a.winRate) return b.winRate - a.winRate
    if (b.pointDiff !== a.pointDiff) return b.pointDiff - a.pointDiff
    return a.player.name.localeCompare(b.player.name)
  })
}

/**
 * Computes head-to-head statistics for one player against every other club member.
 */
export function computeHeadToHead(
  playerId: string,
  players: Player[],
  matches: Match[],
): HeadToHeadStats[] {
  const others = players.filter((p) => p.id !== playerId)
  const h2hMap = new Map<
    string,
    HeadToHeadStats & { orderedResults: Array<'W' | 'L'> }
  >()

  for (const opponent of others) {
    h2hMap.set(opponent.id, {
      opponent,
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      winPercentage: 0,
      lossPercentage: 0,
      pointsWon: 0,
      pointsLost: 0,
      pointDiff: 0,
      gamesWon: 0,
      gamesLost: 0,
      oneGameWins: 0,
      threeGameWins: 0,
      fiveGameWins: 0,
      currentStreak: '—',
      lastPlayedAt: null,
      orderedResults: [],
    })
  }

  // Sort oldest-to-newest to compute streak cleanly
  const chronological = [...matches].sort(
    (a, b) => new Date(a.played_at).getTime() - new Date(b.played_at).getTime(),
  )

  for (const match of chronological) {
    const isP1 = match.player1_id === playerId
    const isP2 = match.player2_id === playerId
    if (!isP1 && !isP2) continue

    const opponentId = isP1 ? match.player2_id : match.player1_id
    const row = h2hMap.get(opponentId)
    if (!row) continue

    row.matchesPlayed += 1
    row.lastPlayedAt = match.played_at

    const didWin = match.winner_id === playerId
    if (didWin) {
      row.wins += 1
      row.orderedResults.push('W')
      if (match.best_of === 1) row.oneGameWins += 1
      else if (match.best_of === 3) row.threeGameWins += 1
      else if (match.best_of === 5) row.fiveGameWins += 1
    } else {
      row.losses += 1
      row.orderedResults.push('L')
    }

    for (const game of getPlayedGames(match)) {
      const scored = isP1 ? game.player1_points : game.player2_points
      const conceded = isP1 ? game.player2_points : game.player1_points
      row.pointsWon += scored
      row.pointsLost += conceded
      if (scored > conceded) row.gamesWon += 1
      else if (conceded > scored) row.gamesLost += 1
    }
  }

  return Array.from(h2hMap.values())
    .map(({ orderedResults, ...rest }) => {
      const winPercentage =
        rest.matchesPlayed > 0 ? (rest.wins / rest.matchesPlayed) * 100 : 0
      const lossPercentage =
        rest.matchesPlayed > 0 ? (rest.losses / rest.matchesPlayed) * 100 : 0

      let streak = '—'
      if (orderedResults.length > 0) {
        const last = orderedResults[orderedResults.length - 1]
        let count = 0
        for (let i = orderedResults.length - 1; i >= 0; i--) {
          if (orderedResults[i] === last) count += 1
          else break
        }
        streak = `${last}${count}`
      }

      return {
        ...rest,
        winPercentage,
        lossPercentage,
        pointDiff: rest.pointsWon - rest.pointsLost,
        currentStreak: streak,
      }
    })
    .sort((a, b) => {
      if (b.matchesPlayed !== a.matchesPlayed) return b.matchesPlayed - a.matchesPlayed
      if (b.wins !== a.wins) return b.wins - a.wins
      return a.opponent.name.localeCompare(b.opponent.name)
    })
}
