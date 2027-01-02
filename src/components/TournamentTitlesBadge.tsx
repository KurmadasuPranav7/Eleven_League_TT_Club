import { Trophy } from 'lucide-react'

interface TournamentTitlesBadgeProps {
  count: number
  /** Show "title" / "titles" text next to the count (useful on profile headers). */
  showLabel?: boolean
}

/**
 * Compact trophy pill showing how many tournaments a player has won.
 * Renders nothing when count is 0 to keep standings calm and scannable.
 */
export function TournamentTitlesBadge({ count, showLabel = false }: TournamentTitlesBadgeProps) {
  if (count <= 0) return null
  const label = count === 1 ? '1 tournament won' : `${count} tournaments won`

  return (
    <span className="lg-titles" title={label} aria-label={label}>
      <Trophy width={12} height={12} aria-hidden="true" />
      <span>{count}</span>
      {showLabel && (
        <span className="lg-titles__label">{count === 1 ? 'title' : 'titles'}</span>
      )}
    </span>
  )
}
