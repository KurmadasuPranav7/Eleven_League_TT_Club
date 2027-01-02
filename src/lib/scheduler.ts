import { getPlayedGames } from './ttRules.ts'
import type {
  ClubSession,
  ClubSessionMatch,
  Match,
  Player,
  SessionMatchStage,
  TournamentStanding,
} from '../types/club.ts'

export interface ScheduledPair {
  player1Id: string
  player2Id: string
}

/**
 * Fisher-Yates shuffle returning a new array.
 */
function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/**
 * Generates every unique pairing once for a round-robin cycle.
 * On even cycle numbers, flips player sides so players alternate serves/ends.
 */
export function generateRoundRobinPairs(
  playerIds: string[],
  cycleNumber = 1,
): ScheduledPair[] {
  const unique = Array.from(new Set(playerIds))
  const pairs: ScheduledPair[] = []
  const flip = cycleNumber % 2 === 0

  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      pairs.push(
        flip
          ? { player1Id: unique[j], player2Id: unique[i] }
          : { player1Id: unique[i], player2Id: unique[j] },
      )
    }
  }
  return pairs
}

/**
 * Validates whether a balanced fixed-matches draw is possible (every player plays exactly `k` unique opponents).
 */
export function validateFixedMatchesDraw(
  playerCount: number,
  matchesPerPlayer: number,
): string | null {
  if (playerCount < 2) {
    return 'Select at least 2 players.'
  }
  if (!Number.isInteger(matchesPerPlayer) || matchesPerPlayer < 1) {
    return 'Matches per player must be at least 1.'
  }
  if (matchesPerPlayer >= playerCount) {
    return `With ${playerCount} players, each player can play at most ${playerCount - 1} unique opponents.`
  }
  if ((playerCount * matchesPerPlayer) % 2 !== 0) {
    return `Cannot give all ${playerCount} players exactly ${matchesPerPlayer} matches (total slots must be even). Add/remove 1 player or change matches per player.`
  }
  return null
}

/**
 * Generates a balanced draw where every player plays exactly `matchesPerPlayer` unique opponents.
 * Uses a randomized circulant k-regular graph construction so it always succeeds cleanly for valid (n, k).
 */
export function generateFixedMatchPairs(
  playerIds: string[],
  matchesPerPlayer: number,
  rng: () => number = Math.random,
): ScheduledPair[] {
  const unique = Array.from(new Set(playerIds))
  const n = unique.length
  const validationError = validateFixedMatchesDraw(n, matchesPerPlayer)
  if (validationError) {
    throw new Error(validationError)
  }

  // Shuffle players so the circular seating is randomized each draw.
  const ring = shuffle(unique, rng)
  const seen = new Set<string>()
  const pairs: ScheduledPair[] = []

  const addEdge = (a: string, b: string) => {
    const key = pairKey(a, b)
    if (seen.has(key) || a === b) return
    seen.add(key)
    pairs.push(rng() < 0.5 ? { player1Id: a, player2Id: b } : { player1Id: b, player2Id: a })
  }

  const half = Math.floor(matchesPerPlayer / 2)
  for (let step = 1; step <= half; step++) {
    for (let i = 0; i < n; i++) {
      addEdge(ring[i], ring[(i + step) % n])
    }
  }

  // When k is odd, n is guaranteed even by validation; connect opposite seats.
  if (matchesPerPlayer % 2 === 1) {
    const opp = n / 2
    for (let i = 0; i < opp; i++) {
      addEdge(ring[i], ring[i + opp])
    }
  }

  return pairs
}

/**
 * Orders a list of pairings for a single table so players get the largest possible
 * rest gaps between matches (avoiding back-to-back games whenever possible).
 *
 * Optionally accepts the player IDs from the tail of the previous cycle so repeating
 * a cycle also avoids putting the last match's players straight back on the table.
 */
export function orderMatchesForFairRest(
  pairs: ScheduledPair[],
  recentPlayers: string[] = [],
  rng: () => number = Math.random,
): ScheduledPair[] {
  if (pairs.length <= 1) return [...pairs]

  const pool = shuffle(pairs, rng)
  const ordered: ScheduledPair[] = []

  // Track last index each player appeared (negative values for previous cycle tail).
  const lastPlayed = new Map<string, number>()
  const totalRecent = recentPlayers.length
  recentPlayers.forEach((id, idx) => {
    lastPlayed.set(id, idx - totalRecent)
  })

  // Track how many matches each player still has left to balance pacing.
  const remainingCount = new Map<string, number>()
  for (const p of pool) {
    remainingCount.set(p.player1Id, (remainingCount.get(p.player1Id) ?? 0) + 1)
    remainingCount.set(p.player2Id, (remainingCount.get(p.player2Id) ?? 0) + 1)
  }

  const INF_GAP = 1_000_000

  for (let slot = 0; slot < pairs.length; slot++) {
    let bestIdx = 0
    let bestMinGap = -Infinity
    let bestSumGap = -Infinity
    let bestRemaining = -Infinity

    for (let i = 0; i < pool.length; i++) {
      const pair = pool[i]
      const g1 = lastPlayed.has(pair.player1Id)
        ? slot - (lastPlayed.get(pair.player1Id) as number)
        : INF_GAP
      const g2 = lastPlayed.has(pair.player2Id)
        ? slot - (lastPlayed.get(pair.player2Id) as number)
        : INF_GAP

      const minGap = Math.min(g1, g2)
      const sumGap = g1 + g2
      const rem = (remainingCount.get(pair.player1Id) ?? 0) + (remainingCount.get(pair.player2Id) ?? 0)

      if (
        minGap > bestMinGap ||
        (minGap === bestMinGap && sumGap > bestSumGap) ||
        (minGap === bestMinGap && sumGap === bestSumGap && rem > bestRemaining)
      ) {
        bestIdx = i
        bestMinGap = minGap
        bestSumGap = sumGap
        bestRemaining = rem
      }
    }

    const [chosen] = pool.splice(bestIdx, 1)
    ordered.push(chosen)
    lastPlayed.set(chosen.player1Id, slot)
    lastPlayed.set(chosen.player2Id, slot)
    remainingCount.set(chosen.player1Id, (remainingCount.get(chosen.player1Id) ?? 1) - 1)
    remainingCount.set(chosen.player2Id, (remainingCount.get(chosen.player2Id) ?? 1) - 1)
  }

  return ordered
}

/**
 * Computes standings scoped strictly to completed matches within a single tournament/session.
 */
export function computeTournamentStandings(
  playerIds: string[],
  players: Player[],
  sessionMatches: ClubSessionMatch[],
  matchesById: Map<string, Match>,
): TournamentStanding[] {
  const playerMap = new Map(players.map((p) => [p.id, p]))
  const table = new Map<string, TournamentStanding>()

  for (const id of playerIds) {
    const player = playerMap.get(id)
    if (!player) continue
    table.set(id, {
      player,
      played: 0,
      wins: 0,
      losses: 0,
      gamesWon: 0,
      gamesLost: 0,
      pointsWon: 0,
      pointsLost: 0,
      pointDiff: 0,
    })
  }

  for (const slot of sessionMatches) {
    if ((slot.stage ?? 'group') !== 'group') continue
    if (slot.status !== 'completed' || !slot.match_id) continue
    const match = matchesById.get(slot.match_id)
    if (!match) continue

    const s1 = table.get(match.player1_id)
    const s2 = table.get(match.player2_id)
    if (!s1 || !s2) continue

    s1.played += 1
    s2.played += 1
    if (match.winner_id === match.player1_id) {
      s1.wins += 1
      s2.losses += 1
    } else if (match.winner_id === match.player2_id) {
      s2.wins += 1
      s1.losses += 1
    }

    for (const game of getPlayedGames(match)) {
      s1.pointsWon += game.player1_points
      s1.pointsLost += game.player2_points
      s2.pointsWon += game.player2_points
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

  return Array.from(table.values())
    .map((entry) => ({
      ...entry,
      pointDiff: entry.pointsWon - entry.pointsLost,
    }))
    .sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins
      const gameDiffA = a.gamesWon - a.gamesLost
      const gameDiffB = b.gamesWon - b.gamesLost
      if (gameDiffB !== gameDiffA) return gameDiffB - gameDiffA
      if (b.pointDiff !== a.pointDiff) return b.pointDiff - a.pointDiff
      return a.player.name.localeCompare(b.player.name)
    })
}

export interface KnockoutSlotToCreate {
  stage: Extract<SessionMatchStage, 'semi_final' | 'final'>
  match_order: number
  player1_id: string
  player2_id: string
}

/**
 * Returns the Best-of format for a given slot (group stage vs knockout override).
 */
export function getSlotBestOf(
  session: Pick<ClubSession, 'best_of' | 'knockout_best_of'>,
  slot: Pick<ClubSessionMatch, 'stage'>,
): number {
  const stage = slot.stage ?? 'group'
  if (stage === 'semi_final' || stage === 'final') {
    return session.knockout_best_of ?? session.best_of
  }
  return session.best_of
}

/**
 * Determines whether knockout matches are ready to be auto-generated:
 * - 4 players: Final only (#1 vs #2) once all group matches finish.
 * - 5+ players: Semi-finals (#1 vs #4, #2 vs #3) once all group matches finish,
 *   then Final (SF1 winner vs SF2 winner) once both semis are completed.
 */
export function getNextKnockoutSlots(
  session: Pick<ClubSession, 'kind' | 'has_knockouts' | 'player_ids'>,
  players: Player[],
  sessionMatches: ClubSessionMatch[],
  matchesById: Map<string, Match>,
): KnockoutSlotToCreate[] {
  if (session.kind === 'casual' || !session.has_knockouts) return []
  if (session.player_ids.length < 4) return []

  const groupSlots = sessionMatches.filter((s) => (s.stage ?? 'group') === 'group')
  const semiSlots = sessionMatches
    .filter((s) => s.stage === 'semi_final')
    .sort((a, b) => a.match_order - b.match_order)
  const finalSlots = sessionMatches.filter((s) => s.stage === 'final')

  // 4-player tournament: skip semi-finals and go straight to Final (#1 vs #2).
  if (session.player_ids.length === 4) {
    if (groupSlots.length === 0 || finalSlots.length > 0) return []
    const allGroupDone = groupSlots.every((s) => s.status !== 'pending')
    if (!allGroupDone) return []

    const standings = computeTournamentStandings(
      session.player_ids,
      players,
      groupSlots,
      matchesById,
    )
    if (standings.length < 2) return []

    return [
      {
        stage: 'final',
        match_order: 1,
        player1_id: standings[0].player.id,
        player2_id: standings[1].player.id,
      },
    ]
  }

  // 5+ player tournament: Step 1 -> create SF1 (#1 vs #4) and SF2 (#2 vs #3).
  if (groupSlots.length > 0 && semiSlots.length === 0) {
    const allGroupDone = groupSlots.every((s) => s.status !== 'pending')
    if (!allGroupDone) return []

    const standings = computeTournamentStandings(
      session.player_ids,
      players,
      groupSlots,
      matchesById,
    )
    if (standings.length < 4) return []

    return [
      {
        stage: 'semi_final',
        match_order: 1,
        player1_id: standings[0].player.id,
        player2_id: standings[3].player.id,
      },
      {
        stage: 'semi_final',
        match_order: 2,
        player1_id: standings[1].player.id,
        player2_id: standings[2].player.id,
      },
    ]
  }

  // 5+ player tournament: Step 2 -> create Final once both semi-finals are completed.
  if (semiSlots.length === 2 && finalSlots.length === 0) {
    const sf1 = semiSlots[0]
    const sf2 = semiSlots[1]
    if (sf1.status !== 'completed' || sf2.status !== 'completed') return []
    if (!sf1.match_id || !sf2.match_id) return []

    const m1 = matchesById.get(sf1.match_id)
    const m2 = matchesById.get(sf2.match_id)
    if (!m1?.winner_id || !m2?.winner_id) return []
    if (m1.winner_id === m2.winner_id) return []

    return [
      {
        stage: 'final',
        match_order: 1,
        player1_id: m1.winner_id,
        player2_id: m2.winner_id,
      },
    ]
  }

  return []
}

/**
 * Counts how many tournaments each player has won across all non-casual sessions.
 * - Knockout tournaments (4+ players): winner of the completed Final match.
 * - Round-robin / fixed-matches tournaments without knockouts: top of final standings
 *   once marked completed or once all group matches are finished/skipped.
 */
export function computeTournamentWins(
  sessions: ClubSession[],
  sessionMatches: ClubSessionMatch[],
  players: Player[],
  matchesById: Map<string, Match>,
): Map<string, number> {
  const wins = new Map<string, number>()
  const slotsBySession = new Map<string, ClubSessionMatch[]>()

  for (const slot of sessionMatches) {
    const list = slotsBySession.get(slot.session_id) ?? []
    list.push(slot)
    slotsBySession.set(slot.session_id, list)
  }

  for (const session of sessions) {
    if (session.kind === 'casual') continue
    const slots = slotsBySession.get(session.id) ?? []
    let winnerId: string | null = null

    if (session.has_knockouts && session.player_ids.length >= 4) {
      const finalSlot = slots.find((s) => s.stage === 'final' && s.status === 'completed' && s.match_id)
      const finalMatch = finalSlot?.match_id ? matchesById.get(finalSlot.match_id) : undefined
      if (finalMatch?.winner_id) {
        winnerId = finalMatch.winner_id
      }
    } else {
      const groupSlots = slots.filter((s) => (s.stage ?? 'group') === 'group')
      const hasCompleted = groupSlots.some((s) => s.status === 'completed' && s.match_id)
      const allResolved = groupSlots.length > 0 && groupSlots.every((s) => s.status !== 'pending')
      if (hasCompleted && (session.status === 'completed' || allResolved)) {
        const standings = computeTournamentStandings(
          session.player_ids,
          players,
          groupSlots,
          matchesById,
        )
        if (standings.length > 0 && standings[0].played > 0) {
          winnerId = standings[0].player.id
        }
      }
    }

    if (winnerId) {
      wins.set(winnerId, (wins.get(winnerId) ?? 0) + 1)
    }
  }

  return wins
}
