import type { ExpertiseLevel } from '../types/club'

interface ExpertiseBadgeProps {
  level: ExpertiseLevel
}

const PIPS: Record<ExpertiseLevel, number> = {
  Beginner: 1,
  Intermediate: 2,
  Advanced: 3,
  'Club Pro': 4,
}

/**
 * Expertise level shown as the label plus four pips (filled up to the player's level).
 */
export function ExpertiseBadge({ level }: ExpertiseBadgeProps) {
  const filled = PIPS[level]
  return (
    <span className="lg-level">
      <span className="lg-level__pips" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <i key={n} className={n <= filled ? 'on' : undefined} />
        ))}
      </span>
      {level}
    </span>
  )
}