/** Players with fewer matches than this are shown as "Provisional". */
export const PROVISIONAL_BELOW = 5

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