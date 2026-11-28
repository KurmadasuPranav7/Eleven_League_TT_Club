import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ArrowDown, ArrowUp, CheckCircle2, Minus, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { deleteMatch, fetchMatches, fetchPlayers } from '../lib/clubApi'
import { eloDelta } from '../lib/elo'
import { getPlayedGames } from '../lib/ttRules'
import type { Match, Player } from '../types/club'

type FormatFilter = 'all' | '1' | '3' | '5' | '7+'

const FORMATS: { value: FormatFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: '1', label: '1 game' },
  { value: '3', label: 'Best of 3' },
  { value: '5', label: 'Best of 5' },
  { value: '7+', label: '7+' },
]

function EloChange({ name, delta }: { name: string; delta: number }) {
  const tone = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'
  return (
    <span className={`cl-elo cl-elo--${tone}`}>
      {delta > 0 ? (
        <ArrowUp width={13} height={13} aria-hidden="true" />
      ) : delta < 0 ? (
        <ArrowDown width={13} height={13} aria-hidden="true" />
      ) : (
        <Minus width={13} height={13} aria-hidden="true" />
      )}
      {name} {delta > 0 ? `gained ${delta} ELO` : delta < 0 ? `lost ${-delta} ELO` : 'had no ELO change'}
    </span>
  )
}

/**
 * Match log: a month-grouped ledger with game-by-game scores.
 */
export function MatchesPage() {
  const { currentPlayer } = useAuth()
  const location = useLocation()
  const [players, setPlayers] = useState<Player[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [playerFilter, setPlayerFilter] = useState('')
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all')
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(() =>
    (location.state as { saved?: boolean } | null)?.saved ? 'Match saved to the log.' : null,
  )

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
        setError(err instanceof Error ? err.message : 'Could not load matches.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [attempt])

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), 4500)
    return () => window.clearTimeout(t)
  }, [notice])

  const retry = () => {
    setError(null)
    setLoading(true)
    setAttempt((a) => a + 1)
  }

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players])

  const filteredMatches = useMemo(() => {
    return matches.filter((match) => {
      if (playerFilter && match.player1_id !== playerFilter && match.player2_id !== playerFilter) return false
      if (formatFilter === '1' && match.best_of !== 1) return false
      if (formatFilter === '3' && match.best_of !== 3) return false
      if (formatFilter === '5' && match.best_of !== 5) return false
      if (formatFilter === '7+' && match.best_of < 7) return false
      return true
    })
  }, [matches, playerFilter, formatFilter])

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: Match[] }[] = []
    for (const m of filteredMatches) {
      const d = new Date(m.played_at)
      const key = `${d.getFullYear()}-${d.getMonth()}`
      const last = out[out.length - 1]
      if (last && last.key === key) last.items.push(m)
      else {
        out.push({
          key,
          label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
          items: [m],
        })
      }
    }
    return out
  }, [filteredMatches])

  const filtering = Boolean(playerFilter) || formatFilter !== 'all'

  const handleDelete = async (matchId: string) => {
    setDeletingId(matchId)
    setError(null)
    try {
      await deleteMatch(matchId)
      setMatches((prev) => prev.filter((m) => m.id !== matchId))
      setConfirmingId(null)
      setNotice('Match deleted.')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not delete the match.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="lg-page">
      <header className="lg-pagehead">
        <div>
          <h1 className="lg-h1">Match log</h1>
          <p className="lg-sub">Every completed match with its game-by-game scores.</p>
        </div>
        <Link to="/matches/new" className="lg-btn lg-btn--primary">
          <Plus width={16} height={16} aria-hidden="true" />
          Record a match
        </Link>
      </header>

      {notice && (
        <div className="lg-alert lg-alert--success" role="status" style={{ marginBlockEnd: '1.5rem' }}>
          <CheckCircle2 width={18} height={18} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      <div className="lg-toolbar">
        <div className="lg-inline">
          <label htmlFor="filter-player" className="lg-label">Player</label>
          <select
            id="filter-player"
            value={playerFilter}
            onChange={(e) => setPlayerFilter(e.target.value)}
            className="lg-select lg-select--auto"
          >
            <option value="">All players</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        <div role="group" aria-label="Match format" className="lg-seg">
          {FORMATS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={formatFilter === f.value}
              onClick={() => setFormatFilter(f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {filtering && !loading && !error && (
        <p className="lg-sub" role="status" style={{ marginBlockEnd: '1rem' }}>
          Showing {filteredMatches.length} of {matches.length} matches.
        </p>
      )}

      {loading ? (
        <div className="lg-skeleton" role="status">
          <span className="lg-sr">Loading matches…</span>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="lg-skel" style={{ height: '5.5rem' }} />
          ))}
        </div>
      ) : error ? (
        <div className="lg-alert lg-alert--error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={retry} className="lg-btn lg-btn--sm lg-alert__action">
            Try again
          </button>
        </div>
      ) : filteredMatches.length === 0 ? (
        <div className="lg-empty">
          {filtering ? (
            <>
              <h2 className="lg-h2">No matches for this filter</h2>
              <p className="lg-sub">Try a different player or format.</p>
              <button
                type="button"
                className="lg-btn"
                onClick={() => {
                  setPlayerFilter('')
                  setFormatFilter('all')
                }}
              >
                Clear filters
              </button>
            </>
          ) : (
            <>
              <h2 className="lg-h2">No matches yet</h2>
              <p className="lg-sub">Played one? Log the score and it lands in the standings.</p>
              <Link to="/matches/new" className="lg-btn lg-btn--primary">Record the first match</Link>
            </>
          )}
        </div>
      ) : (
        <div>
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label}>
              <h2 className="lg-month">{group.label}</h2>
              <ul>
                {group.items.map((match) => {
                  const p1 = playerMap.get(match.player1_id)
                  const p2 = playerMap.get(match.player2_id)
                  const ref = match.referee_id ? playerMap.get(match.referee_id) : null
                  const playedGames = getPlayedGames(match)
                  const p1Games = playedGames.filter((g) => g.player1_points > g.player2_points).length
                  const p2Games = playedGames.filter((g) => g.player2_points > g.player1_points).length
                  const when = new Date(match.played_at)
                  const p1Won = match.winner_id === match.player1_id
                  const p2Won = match.winner_id === match.player2_id
                  const e1 = eloDelta(match.player1_elo_before, match.player1_elo_after)
                  const e2 = eloDelta(match.player2_elo_before, match.player2_elo_after)

                  return (
                    <li key={match.id} className="lg-match">
                      <time className="lg-match__date" dateTime={when.toISOString()}>
                        <span className="lg-match__day">{when.getDate()}</span>
                        <span className="lg-match__wk">
                          {when.toLocaleDateString(undefined, { weekday: 'short' })}
                        </span>
                      </time>

                      <div>
                        <div className="lg-match__line">
                          <span className={`lg-pname${p1Won ? ' is-win' : ''}`}>
                            <Link to={`/players/${match.player1_id}`}>{p1?.name ?? 'Unknown'}</Link>
                            {p1Won && <span className="lg-sr"> (winner)</span>}
                          </span>
                          <span className="lg-scoreline" aria-label={`${p1Games} games to ${p2Games}`}>
                            {p1Games}–{p2Games}
                          </span>
                          <span className={`lg-pname${p2Won ? ' is-win' : ''}`}>
                            <Link to={`/players/${match.player2_id}`}>{p2?.name ?? 'Unknown'}</Link>
                            {p2Won && <span className="lg-sr"> (winner)</span>}
                          </span>
                        </div>

                        <div className="lg-match__chips">
                          <span className="lg-chip">Best of {match.best_of}</span>
                          {playedGames.map((g) => (
                            <span key={g.id} className="lg-score">
                              G{g.game_number}&nbsp;&nbsp;{g.player1_points}–{g.player2_points}
                            </span>
                          ))}
                        </div>

                        {e1 !== null && e2 !== null && (
                          <p className="cl-eloline">
                            <EloChange name={p1?.name ?? 'Unknown'} delta={e1} />
                            <EloChange name={p2?.name ?? 'Unknown'} delta={e2} />
                          </p>
                        )}

                        {(ref || match.notes) && (
                          <p className="lg-match__meta">
                            {ref && <>Referee: {ref.name}. </>}
                            {match.notes}
                          </p>
                        )}
                      </div>

                      {currentPlayer?.role === 'admin' && (
                        <div className="lg-match__admin">
                          {confirmingId === match.id ? (
                            <>
                              <button
                                type="button"
                                disabled={deletingId === match.id}
                                onClick={() => void handleDelete(match.id)}
                                className="lg-btn lg-btn--sm lg-btn--danger"
                              >
                                {deletingId === match.id ? 'Deleting…' : 'Confirm delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmingId(null)}
                                className="lg-btn lg-btn--sm"
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmingId(match.id)}
                              aria-label={`Delete match between ${p1?.name ?? 'Unknown'} and ${p2?.name ?? 'Unknown'}`}
                              className="lg-btn lg-btn--sm lg-btn--danger"
                            >
                              <Trash2 width={14} height={14} aria-hidden="true" />
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}