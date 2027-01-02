import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown, ChevronUp, Crown, Plus, Search } from 'lucide-react'
import { ExpertiseBadge } from '../components/ExpertiseBadge'
import { TournamentTitlesBadge } from '../components/TournamentTitlesBadge'
import { useAuth } from '../context/useAuth'
import {
  fetchClubSessions,
  fetchMatches,
  fetchPlayers,
  fetchTournamentSessionMatches,
} from '../lib/clubApi'
import { PROVISIONAL_BELOW } from '../lib/elo'
import { computeTournamentWins } from '../lib/scheduler'
import type { Player } from '../types/club'

type SortKey = 'elo' | 'wins' | 'winRate' | 'played' | 'pointsWon' | 'pointDiff'
type Direction = 'asc' | 'desc'

interface Row {
  player: Player
  elo: number
  played: number
  wins: number
  losses: number
  winRate: number
  pointsWon: number
  pointsLost: number
  pointDiff: number
  /** ELO rank among players who have played; null until their first match. */
  rank: number | null
}

const REFRESH_MS = 30_000

const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
const diffClass = (n: number) => (n > 0 ? 'lg-win' : n < 0 ? 'lg-lose' : 'lg-muted')
const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase()
const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Counts up to `target`, and glides from the old value when it changes. */
function useCountUp(target: number) {
  const [value, setValue] = useState(0)
  const from = useRef(0)

  useEffect(() => {
    if (reducedMotion()) return
    const begin = from.current
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 800)
      const v = Math.round(begin + (target - begin) * (1 - Math.pow(1 - p, 3)))
      from.current = v
      setValue(v)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target])

  return reducedMotion() ? target : value
}

function PodiumCard({ row, place }: { row: Row; place: 1 | 2 | 3 }) {
  const elo = useCountUp(row.elo)
  return (
    <Link to={`/players/${row.player.id}`} className={`cl-pod cl-pod--${place}`}>
      <span className="cl-pod__crown" aria-hidden="true">
        {place === 1 && <Crown width={22} height={22} />}
      </span>
      <span className="cl-pod__avatar" aria-hidden="true">{initials(row.player.name)}</span>
      <span className="cl-pod__name">
        <span className="lg-sr">Rank {place}. </span>
        {row.player.name}
      </span>
      <span className="cl-pod__elo">
        {elo}
        <small>ELO</small>
      </span>
      <span className="cl-pod__meta">
        {row.wins}–{row.losses} · {row.winRate.toFixed(0)}% wins
      </span>
      <span className="cl-pod__step" aria-hidden="true">{place}</span>
    </Link>
  )
}

function SortTh({
  label,
  field,
  sort,
  onSort,
  className,
}: {
  label: string
  field: SortKey
  sort: { key: SortKey; dir: Direction }
  onSort: (key: SortKey) => void
  className?: string
}) {
  const active = sort.key === field
  return (
    <th
      scope="col"
      className={className}
      aria-sort={active ? (sort.dir === 'desc' ? 'descending' : 'ascending') : 'none'}
    >
      <button type="button" className="cl-sort" onClick={() => onSort(field)}>
        {label}
        {active && (sort.dir === 'desc' ? <ChevronDown width={14} height={14} aria-hidden="true" /> : <ChevronUp width={14} height={14} aria-hidden="true" />)}
      </button>
    </th>
  )
}

/**
 * Club standings: stats strip, animated podium, and a sortable, searchable, live-refreshing table.
 */
export function LeaderboardPage() {
  const { currentPlayer } = useAuth()
  const [players, setPlayers] = useState<Player[]>([])
  const [tournamentWins, setTournamentWins] = useState<Map<string, number>>(() => new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [rankedOnly, setRankedOnly] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; dir: Direction }>({ key: 'elo', dir: 'desc' })

  const hasData = useRef(false)
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  const lastOffsets = useRef(new Map<string, number>())

  // Load, then refresh quietly so the table moves when ratings change.
  useEffect(() => {
    let active = true
    const load = () =>
      fetchPlayers()
        .then(async (list) => {
          if (!active) return
          hasData.current = true
          setPlayers(list)
          setError(null)
          try {
            const [sessions, matches] = await Promise.all([fetchClubSessions(), fetchMatches()])
            const tournamentIds = sessions.filter((s) => s.kind !== 'casual').map((s) => s.id)
            const slots = await fetchTournamentSessionMatches(tournamentIds)
            if (!active) return
            const matchesById = new Map(matches.map((m) => [m.id, m]))
            setTournamentWins(computeTournamentWins(sessions, slots, list, matchesById))
          } catch {
            // Keep standings working even if tournaments schema isn't set up yet.
            if (active) setTournamentWins(new Map())
          }
        })
        .catch((err: unknown) => {
          if (!active || hasData.current) return
          setError(err instanceof Error ? err.message : 'Could not load the standings.')
        })
        .finally(() => {
          if (active) setLoading(false)
        })

    load()
    const timer = window.setInterval(load, REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [attempt])

  const retry = () => {
    setError(null)
    setLoading(true)
    setAttempt((a) => a + 1)
  }

  const rows = useMemo<Row[]>(() => {
    const base: Row[] = players.map((p) => {
      const played = p.matches_played
      return {
        player: p,
        elo: Math.round(Number(p.elo)),
        played,
        wins: p.matches_won,
        losses: played - p.matches_won,
        winRate: played > 0 ? (p.matches_won / played) * 100 : 0,
        pointsWon: p.points_won,
        pointsLost: p.points_lost,
        pointDiff: p.points_won - p.points_lost,
        rank: null,
      }
    })
    base
      .filter((r) => r.played > 0)
      .sort((a, b) => Number(b.player.elo) - Number(a.player.elo) || b.played - a.played)
      .forEach((r, i) => {
        r.rank = i + 1
      })
    return base
  }, [players])

  const ranked = useMemo(() => rows.filter((r) => r.rank !== null), [rows])
  const podium = useMemo(
    () => (ranked.length >= 3 ? [...ranked].sort((a, b) => a.rank! - b.rank!).slice(0, 3) : []),
    [ranked],
  )

  const eloRange = useMemo(() => {
    const values = ranked.map((r) => r.elo)
    return { min: Math.min(...values), max: Math.max(...values) }
  }, [ranked])

  const stats = useMemo(() => {
    const matches = Math.round(rows.reduce((s, r) => s + r.played, 0) / 2)
    const points = rows.reduce((s, r) => s + r.pointsWon, 0)
    const avg = ranked.length > 0 ? Math.round(ranked.reduce((s, r) => s + r.elo, 0) / ranked.length) : null
    return [
      { label: 'Members', value: String(rows.length) },
      { label: 'Matches', value: String(matches) },
      { label: 'Points played', value: String(points) },
      { label: 'Average ELO', value: avg === null ? '—' : String(avg) },
    ]
  }, [rows, ranked])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const value = (r: Row) =>
      sort.key === 'elo' ? Number(r.player.elo)
        : sort.key === 'wins' ? r.wins
        : sort.key === 'winRate' ? r.winRate
        : sort.key === 'played' ? r.played
        : sort.key === 'pointsWon' ? r.pointsWon
        : r.pointDiff
    const dir = sort.dir === 'desc' ? 1 : -1

    return rows
      .filter((r) => (needle ? r.player.name.toLowerCase().includes(needle) : true))
      .filter((r) => (rankedOnly ? r.played >= PROVISIONAL_BELOW : true))
      .sort((a, b) => {
        const d = value(b) - value(a)
        return d !== 0 ? d * dir : Number(b.player.elo) - Number(a.player.elo)
      })
  }, [rows, query, rankedOnly, sort])

  // FLIP: when the order changes, slide each row from where it was to where it is.
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const top = body.getBoundingClientRect().top
    const next = new Map<string, number>()
    body.querySelectorAll<HTMLElement>('tr[data-id]').forEach((tr) => {
      const id = tr.dataset.id!
      const offset = tr.getBoundingClientRect().top - top
      next.set(id, offset)
      const before = lastOffsets.current.get(id)
      if (before !== undefined && !reducedMotion() && Math.abs(before - offset) > 1) {
        tr.animate(
          [{ transform: `translateY(${before - offset}px)` }, { transform: 'none' }],
          { duration: 340, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        )
      }
    })
    lastOffsets.current = next
  }, [visible])

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }))

  return (
    <div className="lg-page">
      <header className="lg-pagehead">
        <div>
          <h1 className="lg-h1">Club standings</h1>
          <p className="lg-sub">Ranked by ELO. Every match logged, every point counted.</p>
        </div>
        <Link to="/matches/new" className="lg-btn lg-btn--primary">
          <Plus width={16} height={16} aria-hidden="true" />
          Record a match
        </Link>
      </header>

      <dl className="cl-stats" aria-label="Club statistics">
        {stats.map((s) => (
          <div key={s.label} className="cl-stat">
            <dt>{s.label}</dt>
            <dd>{loading ? '–' : s.value}</dd>
          </div>
        ))}
      </dl>

      {podium.length === 3 && !loading && (
        <section aria-labelledby="podium-heading">
          <h2 id="podium-heading" className="lg-sr">Top three players</h2>
          <div className="cl-podium">
            {podium.map((row, i) => (
              <PodiumCard key={row.player.id} row={row} place={(i + 1) as 1 | 2 | 3} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="rankings-heading" className="lg-gap">
        <div className="lg-head">
          <div>
            <h2 id="rankings-heading" className="lg-h2">Player rankings</h2>
            <p className="lg-sub">Click a column to sort. Select a player for their full record.</p>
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
          <div role="group" aria-label="Which players to show" className="lg-seg">
            <button type="button" aria-pressed={!rankedOnly} onClick={() => setRankedOnly(false)}>
              Everyone
            </button>
            <button type="button" aria-pressed={rankedOnly} onClick={() => setRankedOnly(true)}>
              {PROVISIONAL_BELOW}+ matches
            </button>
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
        ) : visible.length === 0 ? (
          <div className="lg-empty">
            {rows.length === 0 ? (
              <>
                <h3 className="lg-h2">No players yet</h3>
                <p className="lg-sub">The standings fill in as soon as members join and play.</p>
                <Link to="/signup" className="lg-btn lg-btn--primary">Sign up the first player</Link>
              </>
            ) : (
              <>
                <h3 className="lg-h2">No players match</h3>
                <p className="lg-sub">Try a different search, or show everyone.</p>
                <button
                  type="button"
                  className="lg-btn"
                  onClick={() => {
                    setQuery('')
                    setRankedOnly(false)
                  }}
                >
                  Clear filters
                </button>
              </>
            )}
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-labelledby="leaderboard-caption" className="cl-tablewrap">
            <table className="cl-table">
              <caption id="leaderboard-caption" className="lg-sr">
                Club leaderboard, sortable by column
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="cl-col-rank">#</th>
                  <th scope="col">Player</th>
                  <SortTh label="ELO" field="elo" sort={sort} onSort={toggleSort} className="cl-col-elo" />
                  <SortTh label="W–L" field="wins" sort={sort} onSort={toggleSort} />
                  <SortTh label="Win %" field="winRate" sort={sort} onSort={toggleSort} className="cl-hide-sm" />
                  <SortTh label="Matches" field="played" sort={sort} onSort={toggleSort} className="cl-hide-sm" />
                  <SortTh label="Pts won" field="pointsWon" sort={sort} onSort={toggleSort} className="cl-hide-sm" />
                  <th scope="col" className="cl-hide-sm">Pts lost</th>
                  <SortTh label="+/−" field="pointDiff" sort={sort} onSort={toggleSort} className="cl-hide-sm" />
                </tr>
              </thead>
              <tbody ref={bodyRef}>
                {visible.map((row) => {
                  const isYou = currentPlayer?.id === row.player.id
                  const range = eloRange.max - eloRange.min
                  const pct = row.rank === null ? 0 : range === 0 ? 100 : 12 + ((row.elo - eloRange.min) / range) * 88
                  return (
                    <tr key={row.player.id} data-id={row.player.id} className={isYou ? 'is-you' : undefined}>
                      <td className="cl-col-rank">
                        {row.rank === null ? (
                          <span className="lg-muted">—</span>
                        ) : (
                          <span className={`cl-rank${row.rank <= 3 ? ` cl-rank--${row.rank}` : ''}`}>
                            <span className="lg-sr">Rank </span>
                            {row.rank}
                          </span>
                        )}
                      </td>
                      <th scope="row">
                        <div className="lg-player__tags">
                          <Link to={`/players/${row.player.id}`} className="lg-player__name">
                            {row.player.name}
                          </Link>
                          <TournamentTitlesBadge count={tournamentWins.get(row.player.id) ?? 0} />
                          {isYou && <span className="lg-you">You</span>}
                          {row.played === 0 ? (
                            <span className="lg-chip">Unranked</span>
                          ) : row.played < PROVISIONAL_BELOW ? (
                            <span className="lg-chip" title={`Fewer than ${PROVISIONAL_BELOW} matches played`}>
                              Provisional
                            </span>
                          ) : null}
                          <span className="cl-hide-sm"><ExpertiseBadge level={row.player.expertise} /></span>
                        </div>
                      </th>
                      <td className="cl-col-elo">
                        <span className="cl-elo-val">{row.elo}</span>
                        <span className="cl-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                      </td>
                      <td>{row.wins}–{row.losses}</td>
                      <td className="cl-hide-sm">{row.played > 0 ? `${row.winRate.toFixed(1)}%` : '—'}</td>
                      <td className="cl-hide-sm">{row.played}</td>
                      <td className="cl-hide-sm lg-win"><strong>{row.pointsWon}</strong></td>
                      <td className="cl-hide-sm lg-lose">{row.pointsLost}</td>
                      <td className={`cl-hide-sm ${diffClass(row.pointDiff)}`}>{signed(row.pointDiff)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}