import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Search } from 'lucide-react'
import { ExpertiseBadge } from '../components/ExpertiseBadge'
import { useAuth } from '../context/useAuth'
import { fetchMatches, fetchPlayers } from '../lib/clubApi'
import { computeLeaderboard } from '../lib/ttRules'
import type { Match, Player } from '../types/club'

type SortField = 'wins' | 'pointsScored' | 'pointDiff' | 'oneGame' | 'threeGame' | 'fiveGame'

const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
const diffClass = (n: number) => (n > 0 ? 'lg-win' : n < 0 ? 'lg-lose' : 'lg-muted')

/**
 * Club standings: court-line hero, scoreboard tally, leading three, full ranking table.
 */
export function LeaderboardPage() {
  const [players, setPlayers] = useState<Player[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortField>('wins')
  const { currentPlayer } = useAuth()

  useEffect(() => {
    let active = true
    Promise.all([fetchPlayers(), fetchMatches()])
      .then(([p, m]) => {
        if (!active) return
        setPlayers(p)
        setMatches(m)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not load the standings.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [attempt])

  const retry = () => {
    setError(null)
    setLoading(true)
    setAttempt((a) => a + 1)
  }

  const rows = useMemo(() => {
    const base = computeLeaderboard(players, matches)
    const needle = query.trim().toLowerCase()
    const filtered = needle
      ? base.filter((row) => row.player.name.toLowerCase().includes(needle))
      : base

    return [...filtered].sort((a, b) => {
      if (sortBy === 'pointsScored') return b.pointsScored - a.pointsScored
      if (sortBy === 'pointDiff') return b.pointDiff - a.pointDiff
      if (sortBy === 'oneGame') return b.oneGameWins - a.oneGameWins
      if (sortBy === 'threeGame') return b.threeGameWins - a.threeGameWins
      if (sortBy === 'fiveGame') return b.fiveGameWins - a.fiveGameWins
      if (b.matchesWon !== a.matchesWon) return b.matchesWon - a.matchesWon
      if (b.winRate !== a.winRate) return b.winRate - a.winRate
      return b.pointDiff - a.pointDiff
    })
  }, [players, matches, query, sortBy])

  const totalPointsPlayed = useMemo(
    () => rows.reduce((sum, row) => sum + row.pointsScored, 0),
    [rows],
  )

  const showPodium = !query.trim() && rows.length >= 3 && rows[0].matchesPlayed > 0
  const podium = showPodium ? rows.slice(0, 3) : []

  return (
    <div className="lg-page">
      {/* ── Hero ── */}
      <header className="lg-hero lg-dark lg-bleed">
        <picture className="lg-hero__photo">
          <source
            media="(min-width: 768px)"
            srcSet="/assets/img/photo-f49625596-1280.jpg 1280w, /assets/img/photo-f49625596-960.jpg 960w"
            sizes="100vw"
          />
          <img
            src="/assets/img/photo-f49625596-500.jpg"
            srcSet="/assets/img/photo-f49625596-500.jpg 500w"
            sizes="100vw"
            alt="A table tennis bat and ball resting on the table"
            fetchPriority="high"
            decoding="async"
          />
        </picture>
        <div className="lg-hero__inner">
          <div className="lg-hero__copy">
            <h1 className="lg-h1">Club standings</h1>
            <p className="lg-lede">
              Eleven-point singles. Every match logged, every point counted.
            </p>
            <div className="lg-actions">
              <Link to="/matches/new" className="lg-btn lg-btn--primary">
                Record a match
              </Link>
              {!currentPlayer && (
                <Link to="/signup" className="lg-btn lg-btn--light">
                  Join the club
                </Link>
              )}
            </div>
          </div>
          <dl className="lg-tally" aria-label="Club totals">
            <div>
              <dt>Members</dt>
              <dd>{loading ? '–' : players.length}</dd>
            </div>
            <div>
              <dt>Matches</dt>
              <dd>{loading ? '–' : matches.length}</dd>
            </div>
            <div>
              <dt>Points</dt>
              <dd>{loading ? '–' : totalPointsPlayed}</dd>
            </div>
          </dl>
        </div>
      </header>

      {/* ── Leading three ── */}
      {showPodium && (
        <section className="lg-gap" aria-labelledby="podium-heading">
          <h2 id="podium-heading" className="lg-sr">Leading players</h2>
          <div className="lg-podium">
            {podium.map((row, i) => (
              <Link
                key={row.player.id}
                to={`/players/${row.player.id}`}
                className={`lg-podium__item${i === 0 ? ' lg-podium__first' : ''}`}
              >
                <span className="lg-podium__rank" aria-hidden="true">{i + 1}</span>
                <span>
                  <span className="lg-podium__name">{row.player.name}</span>
                  <span className="lg-podium__meta">
                    <span className="lg-sr">Rank {i + 1}. </span>
                    {row.matchesWon}–{row.matchesLost} record, {row.winRate.toFixed(1)}% wins
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── Full ranking ── */}
      <section className="lg-gap" aria-labelledby="rankings-heading">
        <div className="lg-head">
          <div>
            <h2 id="rankings-heading" className="lg-h2">Player rankings</h2>
            <p className="lg-sub">
              Select a player to see their record against every member.
            </p>
          </div>
        </div>

        <div className="lg-toolbar">
          <div className="lg-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search players"
              aria-label="Search players"
              className="lg-input"
            />
          </div>
          <div className="lg-inline">
            <label htmlFor="leaderboard-sort" className="lg-label">Sort by</label>
            <select
              id="leaderboard-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortField)}
              className="lg-select lg-select--auto"
            >
              <option value="wins">Total wins</option>
              <option value="pointsScored">Career points</option>
              <option value="pointDiff">Point difference</option>
              <option value="oneGame">1-game wins</option>
              <option value="threeGame">3-game wins</option>
              <option value="fiveGame">5-game wins</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="lg-skeleton" role="status">
            <span className="lg-sr">Loading standings…</span>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="lg-skel" />
            ))}
          </div>
        ) : error ? (
          <div className="lg-alert lg-alert--error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={retry} className="lg-btn lg-btn--sm lg-alert__action">
              Try again
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="lg-empty">
            {players.length === 0 ? (
              <>
                <h3 className="lg-h2">No players yet</h3>
                <p className="lg-sub">The standings fill in as soon as members join and play.</p>
                <Link to="/signup" className="lg-btn lg-btn--primary">Sign up the first player</Link>
              </>
            ) : (
              <>
                <h3 className="lg-h2">No match for “{query.trim()}”</h3>
                <p className="lg-sub">Check the spelling or clear the search to see everyone.</p>
                <button type="button" className="lg-btn" onClick={() => setQuery('')}>
                  Clear search
                </button>
              </>
            )}
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-labelledby="leaderboard-caption" className="lg-tablewrap">
            <table className="lg-table lg-stack">
              <caption id="leaderboard-caption" className="lg-sr">
                Eleven Point League global leaderboard
              </caption>
              <thead>
                <tr>
                  <th scope="col">Player</th>
                  <th scope="col">W–L</th>
                  <th scope="col">Win %</th>
                  <th scope="col">Pts won</th>
                  <th scope="col">Pts lost</th>
                  <th scope="col">+/−</th>
                  <th scope="col">1G</th>
                  <th scope="col">3G</th>
                  <th scope="col">5G</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={row.player.id} className={currentPlayer?.id === row.player.id ? 'is-you' : undefined}>
                    <th scope="row">
                      <div className="lg-player">
                        <span className="lg-player__rank" aria-label={`Rank ${idx + 1}`}>{idx + 1}</span>
                        <div className="lg-player__tags">
                          <Link to={`/players/${row.player.id}`} className="lg-player__name">
                            {row.player.name}
                          </Link>
                          {currentPlayer?.id === row.player.id && <span className="lg-you">You</span>}
                          <ExpertiseBadge level={row.player.expertise} />
                        </div>
                      </div>
                    </th>
                    <td data-label="W–L">{row.matchesWon}–{row.matchesLost}</td>
                    <td data-label="Win %">
                      {row.matchesPlayed > 0 ? `${row.winRate.toFixed(1)}%` : '—'}
                    </td>
                    <td data-label="Pts won" className="lg-win"><strong>{row.pointsScored}</strong></td>
                    <td data-label="Pts lost" className="lg-lose">{row.pointsLost}</td>
                    <td data-label="+/−" className={diffClass(row.pointDiff)}>{signed(row.pointDiff)}</td>
                    <td data-label="1-game wins">{row.oneGameWins}</td>
                    <td data-label="3-game wins">{row.threeGameWins}</td>
                    <td data-label="5-game wins">{row.fiveGameWins}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}