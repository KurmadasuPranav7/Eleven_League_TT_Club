/** Players with fewer matches than this are shown as "Provisional". */
export const PROVISIONAL_BELOW = 5

export type EloPeriod = '7d' | '30d' | '90d' | 'all'

export interface EloMatchLike {
  id: string
  player1_id: string
  player2_id: string
  winner_id: string
  played_at: string
  player1_elo_before: number | string | null | undefined
  player1_elo_after: number | string | null | undefined
  player2_elo_before: number | string | null | undefined
  player2_elo_after: number | string | null | undefined
}

export interface EloHistoryPoint {
  id: string
  date: string
  timestamp: number
  elo: number
  delta: number | null
  isStart: boolean
  didWin: boolean | null
  opponentId: string | null
  matchId: string | null
}

/**
 * ELO change for one player in one match, as whole points.
 * Uses the rounded before/after values so it always matches what the leaderboard shows.
 * Returns null for matches recorded before ELO existed.
 */
export function eloDelta(
  before: number | string | null | undefined,
  after: number | string | null | undefined,
): number | null {
  if (before == null || after == null) return null
  return Math.round(Number(after)) - Math.round(Number(before))
}

export const formatDelta = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0')

/**
 * Builds a chronological rating-history series for one player from matches that have ELO snapshots.
 * Emits an initial starting point (`isStart: true`) using the first rated match's `elo_before`,
 * followed by one point per rated match.
 */
export function buildEloHistory(
  playerId: string,
  matches: EloMatchLike[],
): EloHistoryPoint[] {
  const rated = matches
    .filter((m) => m.player1_id === playerId || m.player2_id === playerId)
    .map((m) => {
      const isP1 = m.player1_id === playerId
      const before = isP1 ? m.player1_elo_before : m.player2_elo_before
      const after = isP1 ? m.player1_elo_after : m.player2_elo_after
      if (before == null || after == null) return null
      return {
        match: m,
        isP1,
        before: Math.round(Number(before)),
        after: Math.round(Number(after)),
        timestamp: new Date(m.played_at).getTime(),
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.timestamp - b.timestamp || a.match.id.localeCompare(b.match.id))

  if (rated.length === 0) return []

  const first = rated[0]
  const points: EloHistoryPoint[] = [
    {
      id: `start-${first.match.id}`,
      date: first.match.played_at,
      timestamp: first.timestamp,
      elo: first.before,
      delta: null,
      isStart: true,
      didWin: null,
      opponentId: null,
      matchId: null,
    },
  ]

  for (const entry of rated) {
    points.push({
      id: entry.match.id,
      date: entry.match.played_at,
      timestamp: entry.timestamp,
      elo: entry.after,
      delta: entry.after - entry.before,
      isStart: false,
      didWin: entry.match.winner_id === playerId,
      opponentId: entry.isP1 ? entry.match.player2_id : entry.match.player1_id,
      matchId: entry.match.id,
    })
  }

  return points
}

const PERIOD_DAYS: Record<Exclude<EloPeriod, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
}

/**
 * Slices a player's ELO history to the requested time window.
 * Prepends the last rating before the window as the starting point so net change is accurate.
 * Returns an empty array if no rated matches occurred within the period.
 */
export function filterEloHistoryByPeriod(
  history: EloHistoryPoint[],
  period: EloPeriod,
  nowMs: number = Date.now(),
): EloHistoryPoint[] {
  if (period === 'all' || history.length === 0) return history

  const cutoff = nowMs - PERIOD_DAYS[period] * 24 * 60 * 60 * 1000
  const inWindow = history.filter((p) => !p.isStart && p.timestamp >= cutoff)
  if (inWindow.length === 0) return []

  const beforeWindow = history.filter((p) => p.timestamp < cutoff)
  if (beforeWindow.length > 0) {
    const anchor = beforeWindow[beforeWindow.length - 1]
    return [
      {
        ...anchor,
        id: `anchor-${period}-${anchor.id}`,
        isStart: true,
        delta: null,
        didWin: null,
        opponentId: null,
        matchId: null,
      },
      ...inWindow,
    ]
  }

  // All points started inside the window — preserve the original starting point.
  const firstPoint = history[0]
  return firstPoint.isStart ? [firstPoint, ...inWindow] : inWindow
}
