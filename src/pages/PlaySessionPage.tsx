import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ArrowLeft, CheckCircle2, Play, Repeat, SkipForward, Trash2, Trophy, Undo2 } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import {
  deleteClubSession,
  fetchClubSessionDetail,
  fetchMatches,
  fetchPlayers,
  repeatCasualCycle,
  setSessionMatchSlotStatus,
  updateClubSessionStatus,
} from '../lib/clubApi'
import { eloDelta, formatDelta } from '../lib/elo'
import { computeTournamentStandings, getSlotBestOf } from '../lib/scheduler'
import { getPlayedGames } from '../lib/ttRules'
import type { ClubSession, ClubSessionMatch, Match, Player } from '../types/club'

function formatExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) return null
  const msLeft = new Date(expiresAt).getTime() - Date.now()
  if (msLeft <= 0) return 'Expired'
  const hours = Math.floor(msLeft / (60 * 60 * 1000))
  const mins = Math.floor((msLeft % (60 * 60 * 1000)) / (60 * 1000))
  if (hours >= 1) return `Expires in ${hours}h`
  return `Expires in ${Math.max(1, mins)}m`
}

/**
 * Detail view for a casual match cycle or tournament:
 * Up Next match launcher, ordered match queue, Repeat Cycle, and live tournament standings.
 */
export function PlaySessionPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { currentPlayer } = useAuth()
  const isAdmin = currentPlayer?.role === 'admin'

  const [session, setSession] = useState<ClubSession | null>(null)
  const [slots, setSlots] = useState<ClubSessionMatch[]>([])
  const [players, setPlayers] = useState<Player[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)

  const justSaved = Boolean((location.state as { saved?: boolean } | null)?.saved)

  useEffect(() => {
    if (!id) return
    let active = true
    Promise.all([fetchClubSessionDetail(id), fetchPlayers(), fetchMatches()])
      .then(([detail, p, m]) => {
        if (!active) return
        setSession(detail.session)
        setSlots(detail.slots)
        setPlayers(p)
        setMatches(m)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not load session.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [id])

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players])
  const matchesById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches])

  const upNext = useMemo(
    () => slots.find((slot) => slot.status === 'pending') ?? null,
    [slots],
  )

  const completedCount = useMemo(
    () => slots.filter((s) => s.status === 'completed').length,
    [slots],
  )

  const groupSlots = useMemo(
    () => slots.filter((s) => (s.stage ?? 'group') === 'group'),
    [slots],
  )
  const semiSlots = useMemo(
    () =>
      slots
        .filter((s) => s.stage === 'semi_final')
        .sort((a, b) => a.match_order - b.match_order),
    [slots],
  )
  const finalSlot = useMemo(
    () => slots.find((s) => s.stage === 'final') ?? null,
    [slots],
  )
  const finalMatch = finalSlot?.match_id ? matchesById.get(finalSlot.match_id) : undefined
  const champion = finalMatch?.winner_id ? playerMap.get(finalMatch.winner_id) : undefined

  const standings = useMemo(() => {
    if (!session || session.kind === 'casual') return []
    return computeTournamentStandings(session.player_ids, players, groupSlots, matchesById)
  }, [session, players, groupSlots, matchesById])

  const slotsByCycle = useMemo(() => {
    const map = new Map<number, ClubSessionMatch[]>()
    for (const slot of groupSlots) {
      const list = map.get(slot.cycle_number) ?? []
      list.push(slot)
      map.set(slot.cycle_number, list)
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0])
  }, [groupSlots])

  const canManageSession = session ? session.kind === 'casual' || isAdmin : false

  const slotLabel = (slot: ClubSessionMatch) => {
    const stage = slot.stage ?? 'group'
    if (stage === 'semi_final') return `Semi-Final ${slot.match_order}`
    if (stage === 'final') return 'Final'
    return `Cycle ${slot.cycle_number}, Match ${slot.match_order}`
  }

  const buildPlayUrl = (slot: ClubSessionMatch) => {
    if (!session) return '/matches/new'
    const params = new URLSearchParams({
      session: session.id,
      slot: slot.id,
      p1: slot.player1_id,
      p2: slot.player2_id,
      bestOf: String(getSlotBestOf(session, slot)),
    })
    return `/matches/new?${params.toString()}`
  }

  const handleRepeatCycle = async () => {
    if (!session) return
    setBusyAction('repeat')
    setError(null)
    try {
      const newSlots = await repeatCasualCycle(session, slots)
      setSlots((prev) => [...prev, ...newSlots])
      setSession((prev) => (prev ? { ...prev, cycle_number: prev.cycle_number + 1, status: 'active' } : prev))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not repeat cycle.')
    } finally {
      setBusyAction(null)
    }
  }

  const handleSlotStatus = async (slotId: string, nextStatus: 'pending' | 'skipped') => {
    setBusyAction(slotId)
    setError(null)
    try {
      await setSessionMatchSlotStatus(slotId, nextStatus)
      setSlots((prev) => prev.map((s) => (s.id === slotId ? { ...s, status: nextStatus } : s)))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update match slot.')
    } finally {
      setBusyAction(null)
    }
  }

  const handleToggleComplete = async () => {
    if (!session) return
    const nextStatus = session.status === 'completed' ? 'active' : 'completed'
    setBusyAction('status')
    setError(null)
    try {
      await updateClubSessionStatus(session.id, nextStatus)
      setSession((prev) => (prev ? { ...prev, status: nextStatus } : prev))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update status.')
    } finally {
      setBusyAction(null)
    }
  }

  const handleDelete = async () => {
    if (!session) return
    setBusyAction('delete')
    setError(null)
    try {
      await deleteClubSession(session.id)
      navigate('/play')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not delete session.')
      setBusyAction(null)
    }
  }

  if (loading) {
    return (
      <div className="lg-page lg-skeleton" role="status">
        <span className="lg-sr">Loading session…</span>
        <div className="lg-skel" style={{ height: '10rem' }} />
        <div className="lg-skel" style={{ height: '18rem' }} />
      </div>
    )
  }

  if (!session) {
    return (
      <div className="lg-page">
        <div className="lg-gate">
          <h1 className="lg-h1">Session not found</h1>
          <p className="lg-lede">This casual cycle may have expired after 24 hours, or it was removed.</p>
          <Link to="/play" className="lg-btn lg-btn--primary">Back to Play</Link>
        </div>
      </div>
    )
  }

  const isTournament = session.kind !== 'casual'
  const showKnockouts = isTournament && session.has_knockouts && session.player_ids.length >= 4
  const isFourPlayerKnockout = session.player_ids.length === 4
  const knockoutBestOf = session.knockout_best_of ?? session.best_of

  return (
    <div className="lg-page">
      <div style={{ marginBlockEnd: '1rem' }}>
        <Link to="/play" className="lg-btn lg-btn--sm">
          <ArrowLeft width={14} height={14} aria-hidden="true" />
          All sessions
        </Link>
      </div>

      <header className="lg-pagehead">
        <div>
          <h1 className="lg-h1">{session.name}</h1>
          <p className="lg-sub lg-num">
            {session.kind === 'casual'
              ? `Casual cycle · Cycle ${session.cycle_number}`
              : session.kind === 'round_robin'
                ? 'Round-robin tournament'
                : `Fixed-matches tournament (${session.matches_per_player} each)`}
            {' · '}Bo{session.best_of}
            {' · '}{completedCount} / {slots.length} played
            {session.expires_at && ` · ${formatExpiry(session.expires_at)}`}
          </p>
        </div>

        <div className="lg-actions">
          {session.kind === 'casual' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRepeatCycle()}
              className="lg-btn lg-btn--primary"
            >
              <Repeat width={15} height={15} aria-hidden="true" />
              {busyAction === 'repeat' ? 'Adding…' : 'Repeat cycle'}
            </button>
          )}
          {isTournament && isAdmin && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleToggleComplete()}
              className="lg-btn"
            >
              {session.status === 'completed' ? 'Reopen tournament' : 'Mark complete'}
            </button>
          )}
          {canManageSession && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDelete()}
              className="lg-btn lg-btn--danger"
              aria-label={`Delete ${session.name}`}
            >
              <Trash2 width={15} height={15} aria-hidden="true" />
              Delete
            </button>
          )}
        </div>
      </header>

      {justSaved && (
        <div className="lg-alert lg-alert--success" role="status" style={{ marginBlockEnd: '1.25rem' }}>
          <CheckCircle2 width={18} height={18} aria-hidden="true" />
          <span>Match saved and ELO ratings updated.</span>
        </div>
      )}

      {error && (
        <div className="lg-alert lg-alert--error" role="alert" style={{ marginBlockEnd: '1.25rem' }}>
          <span>{error}</span>
        </div>
      )}

      {/* ── Champion banner ── */}
      {champion && (
        <div className="lg-alert lg-alert--success" role="status" style={{ marginBlockEnd: '1.25rem' }}>
          <Trophy width={18} height={18} aria-hidden="true" />
          <span>
            Tournament champion: <strong>{champion.name}</strong>
          </span>
        </div>
      )}

      {/* ── Up next card ── */}
      {upNext ? (
        <section className="lg-board lg-dark" aria-label="Up next match" style={{ marginBlockEnd: '2rem' }}>
          <div className="lg-board__row">
            <span className="lg-board__name lg-board__name--a">
              {playerMap.get(upNext.player1_id)?.name ?? 'Unknown'}
            </span>
            <span className="lg-board__score" style={{ fontSize: 'clamp(1.75rem, 5vw, 2.75rem)' }}>
              <i>vs</i>
            </span>
            <span className="lg-board__name lg-board__name--b">
              {playerMap.get(upNext.player2_id)?.name ?? 'Unknown'}
            </span>
          </div>
          <div className="lg-board__foot">
            <p className="lg-board__rule">
              Up next · {slotLabel(upNext)} · Best of {getSlotBestOf(session, upNext)}
            </p>
            <div className="lg-actions">
              <button
                type="button"
                className="lg-btn lg-btn--sm lg-btn--light"
                disabled={busyAction !== null}
                onClick={() => void handleSlotStatus(upNext.id, 'skipped')}
              >
                <SkipForward width={14} height={14} aria-hidden="true" />
                Skip
              </button>
              <Link to={buildPlayUrl(upNext)} className="lg-btn lg-btn--primary">
                <Play width={15} height={15} aria-hidden="true" />
                Play match
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <div className="lg-empty" style={{ marginBlockEnd: '2rem' }}>
          <p className="lg-sub">
            All scheduled matches in this {session.kind === 'casual' ? 'cycle' : 'tournament'} are finished.
            {session.kind === 'casual' && ' Tap "Repeat cycle" above to start another fair round.'}
          </p>
        </div>
      )}

      {/* ── Knockouts (Semi-Finals & Final) ── */}
      {showKnockouts && (
        <section style={{ marginBlockEnd: '2rem' }} aria-labelledby="knockouts-heading">
          <div className="lg-head">
            <div>
              <h2 id="knockouts-heading" className="lg-h2">
                {isFourPlayerKnockout ? 'Final' : 'Semi-Finals & Final'}
              </h2>
              <p className="lg-sub" style={{ fontSize: '0.875rem' }}>
                {isFourPlayerKnockout
                  ? `Top 2 from the group stage play the Final (Bo${knockoutBestOf}).`
                  : `Top 4 advance (#1 vs #4, #2 vs #3) to the Semi-Finals and Final (Bo${knockoutBestOf}).`}
              </p>
            </div>
          </div>

          <div className="lg-sessionlist">
            {!isFourPlayerKnockout &&
              [1, 2].map((num) => {
                const slot = semiSlots.find((s) => s.match_order === num)
                if (!slot) {
                  const seedHint = num === 1 ? '#1 vs #4' : '#2 vs #3'
                  return (
                    <div key={`sf-placeholder-${num}`} className="lg-slotrow">
                      <div className="lg-slotrow__info">
                        <span className="lg-slotrow__num lg-num">SF{num}</span>
                        <div>
                          <p className="lg-slotrow__players lg-muted">TBD ({seedHint})</p>
                          <p className="lg-slotrow__meta">Unlocks automatically after group matches finish.</p>
                        </div>
                      </div>
                      <span className="lg-chip">Pending group</span>
                    </div>
                  )
                }

                const p1 = playerMap.get(slot.player1_id)
                const p2 = playerMap.get(slot.player2_id)
                const recorded = slot.match_id ? matchesById.get(slot.match_id) : undefined
                const games = recorded ? getPlayedGames(recorded) : []
                const p1Games = games.filter((g) => g.player1_points > g.player2_points).length
                const p2Games = games.filter((g) => g.player2_points > g.player1_points).length

                return (
                  <div key={slot.id} className={`lg-slotrow is-${slot.status}`}>
                    <div className="lg-slotrow__info">
                      <span className="lg-slotrow__num lg-num">SF{num}</span>
                      <div>
                        <p className="lg-slotrow__players">
                          <span className={recorded?.winner_id === slot.player1_id ? 'is-winner' : ''}>
                            {p1?.name ?? 'Unknown'}
                          </span>
                          {recorded ? (
                            <strong className="lg-num"> {p1Games}–{p2Games} </strong>
                          ) : (
                            <span className="lg-muted"> vs </span>
                          )}
                          <span className={recorded?.winner_id === slot.player2_id ? 'is-winner' : ''}>
                            {p2?.name ?? 'Unknown'}
                          </span>
                        </p>
                        <p className="lg-slotrow__meta">Semi-Final {num} · Bo{knockoutBestOf}</p>
                      </div>
                    </div>
                    <div className="lg-actions">
                      {slot.status === 'pending' ? (
                        <Link to={buildPlayUrl(slot)} className="lg-btn lg-btn--sm lg-btn--primary">
                          Play
                        </Link>
                      ) : (
                        <span className="lg-chip lg-chip--win">Done</span>
                      )}
                    </div>
                  </div>
                )
              })}

            {!finalSlot ? (
              <div className="lg-slotrow">
                <div className="lg-slotrow__info">
                  <span className="lg-slotrow__num">Final</span>
                  <div>
                    <p className="lg-slotrow__players lg-muted">
                      {isFourPlayerKnockout ? 'TBD (#1 vs #2)' : 'TBD (Winner SF1 vs Winner SF2)'}
                    </p>
                    <p className="lg-slotrow__meta">
                      {isFourPlayerKnockout
                        ? 'Unlocks automatically after group matches finish.'
                        : 'Unlocks automatically after both Semi-Finals finish.'}
                    </p>
                  </div>
                </div>
                <span className="lg-chip">
                  {isFourPlayerKnockout ? 'Pending group' : 'Pending semis'}
                </span>
              </div>
            ) : (
              (() => {
                const p1 = playerMap.get(finalSlot.player1_id)
                const p2 = playerMap.get(finalSlot.player2_id)
                const games = finalMatch ? getPlayedGames(finalMatch) : []
                const p1Games = games.filter((g) => g.player1_points > g.player2_points).length
                const p2Games = games.filter((g) => g.player2_points > g.player1_points).length

                return (
                  <div className={`lg-slotrow is-${finalSlot.status}`}>
                    <div className="lg-slotrow__info">
                      <span className="lg-slotrow__num">Final</span>
                      <div>
                        <p className="lg-slotrow__players">
                          <span className={finalMatch?.winner_id === finalSlot.player1_id ? 'is-winner' : ''}>
                            {p1?.name ?? 'Unknown'}
                          </span>
                          {finalMatch ? (
                            <strong className="lg-num"> {p1Games}–{p2Games} </strong>
                          ) : (
                            <span className="lg-muted"> vs </span>
                          )}
                          <span className={finalMatch?.winner_id === finalSlot.player2_id ? 'is-winner' : ''}>
                            {p2?.name ?? 'Unknown'}
                          </span>
                        </p>
                        <p className="lg-slotrow__meta">Tournament Final · Bo{knockoutBestOf}</p>
                      </div>
                    </div>
                    <div className="lg-actions">
                      {finalSlot.status === 'pending' ? (
                        <Link to={buildPlayUrl(finalSlot)} className="lg-btn lg-btn--sm lg-btn--primary">
                          Play
                        </Link>
                      ) : (
                        <span className="lg-chip lg-chip--win">Champion</span>
                      )}
                    </div>
                  </div>
                )
              })()
            )}
          </div>
        </section>
      )}

      {/* ── Tournament standings ── */}
      {isTournament && (
        <section style={{ marginBlockEnd: '2rem' }} aria-labelledby="standings-heading">
          <div className="lg-head">
            <h2 id="standings-heading" className="lg-h2">Tournament standings</h2>
          </div>
          <div tabIndex={0} role="region" aria-labelledby="standings-caption" className="lg-tablewrap">
            <table className="lg-table lg-stack">
              <caption id="standings-caption" className="lg-sr">
                Standings for {session.name}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Player</th>
                  <th scope="col">P</th>
                  <th scope="col">W</th>
                  <th scope="col">L</th>
                  <th scope="col">Games</th>
                  <th scope="col">Pts</th>
                  <th scope="col">+/−</th>
                </tr>
              </thead>
              <tbody>
                {standings.map((row, idx) => (
                  <tr key={row.player.id}>
                    <th scope="row">
                      <span className="lg-muted lg-num" style={{ marginInlineEnd: '0.5rem' }}>{idx + 1}.</span>
                      <Link to={`/players/${row.player.id}`} className="lg-link">
                        {row.player.name}
                      </Link>
                    </th>
                    <td data-label="Played" className="lg-num">{row.played}</td>
                    <td data-label="Won" className="lg-num lg-win">{row.wins}</td>
                    <td data-label="Lost" className="lg-num lg-lose">{row.losses}</td>
                    <td data-label="Games" className="lg-num">{row.gamesWon}–{row.gamesLost}</td>
                    <td data-label="Points" className="lg-num">{row.pointsWon}/{row.pointsLost}</td>
                    <td
                      data-label="Point diff"
                      className={`lg-num ${row.pointDiff > 0 ? 'lg-win' : row.pointDiff < 0 ? 'lg-lose' : 'lg-muted'}`}
                    >
                      {row.pointDiff > 0 ? `+${row.pointDiff}` : row.pointDiff}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── Match queue ── */}
      <section aria-labelledby="queue-heading">
        <div className="lg-head">
          <h2 id="queue-heading" className="lg-h2">Match queue</h2>
        </div>

        <div style={{ display: 'grid', gap: '1.5rem' }}>
          {slotsByCycle.map(([cycleNum, cycleSlots]) => (
            <div key={cycleNum}>
              {slotsByCycle.length > 1 && (
                <h3 className="lg-h2" style={{ fontSize: '1rem', marginBlockEnd: '0.6rem' }}>
                  Cycle {cycleNum}
                </h3>
              )}
              <div className="lg-sessionlist">
                {cycleSlots.map((slot) => {
                  const p1 = playerMap.get(slot.player1_id)
                  const p2 = playerMap.get(slot.player2_id)
                  const recorded = slot.match_id ? matchesById.get(slot.match_id) : undefined
                  const games = recorded ? getPlayedGames(recorded) : []
                  const p1Games = games.filter((g) => g.player1_points > g.player2_points).length
                  const p2Games = games.filter((g) => g.player2_points > g.player1_points).length
                  const e1 = recorded ? eloDelta(recorded.player1_elo_before, recorded.player1_elo_after) : null
                  const e2 = recorded ? eloDelta(recorded.player2_elo_before, recorded.player2_elo_after) : null

                  return (
                    <div key={slot.id} className={`lg-slotrow is-${slot.status}`}>
                      <div className="lg-slotrow__info">
                        <span className="lg-slotrow__num lg-num">#{slot.match_order}</span>
                        <div>
                          <p className="lg-slotrow__players">
                            <span className={recorded?.winner_id === slot.player1_id ? 'is-winner' : ''}>
                              {p1?.name ?? 'Unknown'}
                            </span>
                            {recorded ? (
                              <strong className="lg-num"> {p1Games}–{p2Games} </strong>
                            ) : (
                              <span className="lg-muted"> vs </span>
                            )}
                            <span className={recorded?.winner_id === slot.player2_id ? 'is-winner' : ''}>
                              {p2?.name ?? 'Unknown'}
                            </span>
                          </p>
                          {recorded && e1 !== null && e2 !== null && (
                            <p className="lg-slotrow__meta lg-num">
                              {p1?.name ?? 'P1'} {formatDelta(e1)} · {p2?.name ?? 'P2'} {formatDelta(e2)} ELO
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="lg-actions">
                        {slot.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleSlotStatus(slot.id, 'skipped')}
                              className="lg-btn lg-btn--sm"
                            >
                              Skip
                            </button>
                            <Link to={buildPlayUrl(slot)} className="lg-btn lg-btn--sm lg-btn--primary">
                              Play
                            </Link>
                          </>
                        )}
                        {slot.status === 'completed' && (
                          <span className="lg-chip lg-chip--win">Done</span>
                        )}
                        {slot.status === 'skipped' && (
                          <>
                            <span className="lg-chip">Skipped</span>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleSlotStatus(slot.id, 'pending')}
                              className="lg-btn lg-btn--sm"
                            >
                              <Undo2 width={13} height={13} aria-hidden="true" />
                              Restore
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
