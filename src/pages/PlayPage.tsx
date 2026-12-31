import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { CalendarClock, ChevronRight, Plus, Trophy, Users } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import {
  cleanupExpiredCasualSessions,
  createClubSession,
  fetchClubSessions,
  fetchPlayers,
} from '../lib/clubApi'
import { validateFixedMatchesDraw } from '../lib/scheduler'
import type { ClubSession, Player, SessionKind } from '../types/club'

const BEST_OF_OPTIONS = [1, 3, 5, 7] as const
const FIXED_MATCH_OPTIONS = [2, 3, 4] as const

function formatExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) return null
  const msLeft = new Date(expiresAt).getTime() - Date.now()
  if (msLeft <= 0) return 'Expiring soon'
  const hours = Math.floor(msLeft / (60 * 60 * 1000))
  const mins = Math.floor((msLeft % (60 * 60 * 1000)) / (60 * 1000))
  if (hours >= 1) return `Expires in ${hours}h`
  return `Expires in ${Math.max(1, mins)}m`
}

function defaultSessionName(kind: SessionKind): string {
  const day = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  if (kind === 'casual') return `Casual Cycle · ${day}`
  if (kind === 'round_robin') return `Round Robin · ${day}`
  return `Club Draw · ${day}`
}

function kindLabel(kind: SessionKind): string {
  if (kind === 'casual') return 'Casual cycle'
  if (kind === 'round_robin') return 'Round robin'
  return 'Fixed matches'
}

/**
 * Play hub: start a fair casual match cycle (anyone) or host a tournament (admins only),
 * and jump back into active sessions.
 */
export function PlayPage() {
  const navigate = useNavigate()
  const { currentPlayer } = useAuth()
  const isAdmin = currentPlayer?.role === 'admin'

  const [players, setPlayers] = useState<Player[]>([])
  const [sessions, setSessions] = useState<ClubSession[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [showCreator, setShowCreator] = useState(false)
  const [kind, setKind] = useState<SessionKind>('casual')
  const [name, setName] = useState('')
  const [bestOf, setBestOf] = useState<number>(3)
  const [matchesPerPlayer, setMatchesPerPlayer] = useState<number>(3)
  const [hasKnockouts, setHasKnockouts] = useState(false)
  const [knockoutBestOf, setKnockoutBestOf] = useState<number | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void cleanupExpiredCasualSessions().catch(() => {})
    Promise.all([fetchPlayers(), fetchClubSessions()])
      .then(([p, s]) => {
        if (!active) return
        setPlayers(p)
        setSessions(s)
        setSelectedIds(p.slice(0, Math.min(6, p.length)).map((pl) => pl.id))
      })
      .catch((err: unknown) => {
        if (!active) return
        setLoadError(err instanceof Error ? err.message : 'Could not load play sessions.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [])

  const togglePlayer = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const fixedDrawError = useMemo(() => {
    if (kind !== 'fixed_matches') return null
    return validateFixedMatchesDraw(selectedIds.length, matchesPerPlayer)
  }, [kind, selectedIds.length, matchesPerPlayer])

  const projectedMatches = useMemo(() => {
    const n = selectedIds.length
    if (n < 2) return 0
    if (kind === 'fixed_matches') {
      return fixedDrawError ? 0 : (n * matchesPerPlayer) / 2
    }
    return (n * (n - 1)) / 2
  }, [kind, selectedIds.length, matchesPerPlayer, fixedDrawError])

  const casualSessions = useMemo(
    () => sessions.filter((s) => s.kind === 'casual'),
    [sessions],
  )
  const tournaments = useMemo(
    () => sessions.filter((s) => s.kind !== 'casual'),
    [sessions],
  )

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    setCreateError(null)

    if (kind !== 'casual' && !isAdmin) {
      setCreateError('Only admins can create tournaments.')
      return
    }
    if (selectedIds.length < 2) {
      setCreateError('Select at least 2 players.')
      return
    }
    if (kind === 'fixed_matches' && fixedDrawError) {
      setCreateError(fixedDrawError)
      return
    }

    setCreating(true)
    try {
      const created = await createClubSession({
        kind,
        name: name.trim() || defaultSessionName(kind),
        bestOf,
        playerIds: selectedIds,
        matchesPerPlayer: kind === 'fixed_matches' ? matchesPerPlayer : null,
        hasKnockouts: kind !== 'casual' && hasKnockouts && selectedIds.length >= 4,
        knockoutBestOf:
          kind !== 'casual' && hasKnockouts && selectedIds.length >= 4
            ? knockoutBestOf
            : null,
        createdBy: currentPlayer?.id ?? null,
      })
      navigate(`/play/${created.id}`)
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Could not create session.')
    } finally {
      setCreating(false)
    }
  }

  if (loading) {
    return (
      <div className="lg-page lg-skeleton" role="status">
        <span className="lg-sr">Loading play sessions…</span>
        <div className="lg-skel" style={{ height: '7rem' }} />
        <div className="lg-skel" style={{ height: '14rem' }} />
      </div>
    )
  }

  return (
    <div className="lg-page">
      <header className="lg-pagehead">
        <div>
          <h1 className="lg-h1">Play</h1>
          <p className="lg-sub">
            Generate fair match cycles with built-in rest gaps, or host a club tournament.
          </p>
        </div>
        <button
          type="button"
          className="lg-btn lg-btn--primary"
          onClick={() => setShowCreator((prev) => !prev)}
        >
          <Plus width={16} height={16} aria-hidden="true" />
          {showCreator ? 'Close creator' : 'New cycle / tournament'}
        </button>
      </header>

      {loadError && (
        <div className="lg-alert lg-alert--error" role="alert" style={{ marginBlockEnd: '1.5rem' }}>
          <span>{loadError}</span>
        </div>
      )}

      {showCreator && (
        <section className="lg-section lg-playcard" aria-labelledby="creator-heading" style={{ marginBlockEnd: '2rem' }}>
          <h2 id="creator-heading" className="lg-h2" style={{ marginBlockEnd: '1rem' }}>
            Create match schedule
          </h2>

          <form onSubmit={handleCreate} className="lg-stackform">
            <div>
              <span className="lg-label">Mode</span>
              <div className="lg-seg" role="group" aria-label="Schedule mode">
                <button
                  type="button"
                  aria-pressed={kind === 'casual'}
                  onClick={() => setKind('casual')}
                >
                  Casual cycle
                </button>
                <button
                  type="button"
                  disabled={!isAdmin}
                  aria-pressed={kind === 'round_robin'}
                  onClick={() => setKind('round_robin')}
                >
                  Round robin
                </button>
                <button
                  type="button"
                  disabled={!isAdmin}
                  aria-pressed={kind === 'fixed_matches'}
                  onClick={() => setKind('fixed_matches')}
                >
                  Fixed matches
                </button>
              </div>
              <p className="lg-sub" style={{ fontSize: '0.8125rem' }}>
                {kind === 'casual'
                  ? 'Anyone can start a casual cycle. Automatically deleted after 24 hours.'
                  : 'Admin tournament — saved permanently with a standings table and ELO updates.'}
                {!isAdmin && ' Sign in as an admin to create tournaments.'}
              </p>
            </div>

            <div className="lg-playgrid">
              <div>
                <label htmlFor="session-name" className="lg-label">Name</label>
                <input
                  id="session-name"
                  type="text"
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={defaultSessionName(kind)}
                  className="lg-input"
                />
              </div>

              <div>
                <span className="lg-label">Match format</span>
                <div className="lg-pills" role="group" aria-label="Match format">
                  {BEST_OF_OPTIONS.map((num) => (
                    <button
                      key={num}
                      type="button"
                      className="lg-pill"
                      aria-pressed={bestOf === num}
                      onClick={() => setBestOf(num)}
                    >
                      {num === 1 ? '1 game' : `Bo${num}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {kind === 'fixed_matches' && (
              <div>
                <span className="lg-label">Matches per player</span>
                <div className="lg-pills" role="group" aria-label="Matches per player">
                  {FIXED_MATCH_OPTIONS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      className="lg-pill"
                      aria-pressed={matchesPerPlayer === count}
                      onClick={() => setMatchesPerPlayer(count)}
                    >
                      {count} matches
                    </button>
                  ))}
                </div>
                {fixedDrawError && (
                  <p className="lg-game__err" style={{ marginBlockStart: '0.45rem' }}>
                    {fixedDrawError}
                  </p>
                )}
              </div>
            )}

            {kind !== 'casual' && (
              <div>
                <div className="lg-head" style={{ marginBlockEnd: '0.4rem' }}>
                  <span className="lg-label" style={{ margin: 0 }}>Knockouts</span>
                  <div className="lg-seg" role="group" aria-label="Include knockouts">
                    <button
                      type="button"
                      aria-pressed={!hasKnockouts || selectedIds.length < 4}
                      onClick={() => setHasKnockouts(false)}
                    >
                      Off
                    </button>
                    <button
                      type="button"
                      disabled={selectedIds.length < 4}
                      aria-pressed={hasKnockouts && selectedIds.length >= 4}
                      onClick={() => setHasKnockouts(true)}
                    >
                      {selectedIds.length === 4 ? 'Final only' : 'Semi-finals & Final'}
                    </button>
                  </div>
                </div>
                <p className="lg-sub" style={{ fontSize: '0.8125rem' }}>
                  {selectedIds.length < 4
                    ? 'Select at least 4 players to enable knockouts.'
                    : selectedIds.length === 4
                      ? 'Auto-generates the Final (#1 vs #2) once all group matches finish.'
                      : 'Auto-generates Semi-Finals (#1 vs #4, #2 vs #3) after groups, then the Final.'}
                </p>
                {hasKnockouts && selectedIds.length >= 4 && (
                  <div style={{ marginBlockStart: '0.75rem' }}>
                    <span className="lg-label">Knockout format</span>
                    <div className="lg-pills" role="group" aria-label="Knockout match format">
                      <button
                        type="button"
                        className="lg-pill"
                        aria-pressed={knockoutBestOf === null}
                        onClick={() => setKnockoutBestOf(null)}
                      >
                        Same (Bo{bestOf})
                      </button>
                      {BEST_OF_OPTIONS.map((num) => (
                        <button
                          key={num}
                          type="button"
                          className="lg-pill"
                          aria-pressed={knockoutBestOf === num}
                          onClick={() => setKnockoutBestOf(num)}
                        >
                          {num === 1 ? '1 game' : `Bo${num}`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="lg-head" style={{ marginBlockEnd: '0.5rem' }}>
                <span className="lg-label" style={{ margin: 0 }}>
                  Attending players ({selectedIds.length})
                </span>
                <div className="lg-actions">
                  <button
                    type="button"
                    className="lg-btn lg-btn--sm"
                    onClick={() => setSelectedIds(players.map((p) => p.id))}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="lg-btn lg-btn--sm"
                    onClick={() => setSelectedIds([])}
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="lg-pills" role="group" aria-label="Select players">
                {players.map((player) => {
                  const selected = selectedIds.includes(player.id)
                  return (
                    <button
                      key={player.id}
                      type="button"
                      className="lg-pill"
                      aria-pressed={selected}
                      onClick={() => togglePlayer(player.id)}
                    >
                      {player.name}
                    </button>
                  )
                })}
              </div>

              {selectedIds.length >= 2 && projectedMatches > 0 && (
                <p className="lg-sub lg-num" style={{ fontSize: '0.875rem', marginBlockStart: '0.5rem' }}>
                  Generates <strong>{projectedMatches}</strong> match{projectedMatches === 1 ? '' : 'es'} ordered to maximize rest between turns.
                </p>
              )}
            </div>

            {createError && (
              <div className="lg-alert lg-alert--error" role="alert">
                <span>{createError}</span>
              </div>
            )}

            <div className="lg-submitbar">
              <button
                type="submit"
                disabled={creating || selectedIds.length < 2 || Boolean(fixedDrawError)}
                className="lg-btn lg-btn--primary"
              >
                {creating ? 'Generating…' : kind === 'casual' ? 'Generate cycle' : 'Create tournament'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ── Active casual cycles ── */}
      <section aria-labelledby="casual-heading">
        <div className="lg-head">
          <div>
            <h2 id="casual-heading" className="lg-h2">Casual cycles</h2>
            <p className="lg-sub">Temporary fair rotations for today’s club session (auto-deleted after 24h).</p>
          </div>
        </div>

        {casualSessions.length === 0 ? (
          <div className="lg-empty">
            <p className="lg-sub">No active casual cycles right now. Start one when players arrive.</p>
          </div>
        ) : (
          <div className="lg-sessionlist">
            {casualSessions.map((session) => (
              <Link key={session.id} to={`/play/${session.id}`} className="lg-sessionrow">
                <div className="lg-sessionrow__main">
                  <div className="lg-sessionrow__top">
                    <span className="lg-sessionrow__name">{session.name}</span>
                    <span className="lg-chip">{kindLabel(session.kind)}</span>
                    <span className="lg-chip">Bo{session.best_of}</span>
                  </div>
                  <p className="lg-sessionrow__meta">
                    <span><Users width={14} height={14} aria-hidden="true" /> {session.player_ids.length} players</span>
                    <span>Cycle {session.cycle_number}</span>
                    {session.expires_at && (
                      <span><CalendarClock width={14} height={14} aria-hidden="true" /> {formatExpiry(session.expires_at)}</span>
                    )}
                  </p>
                </div>
                <ChevronRight width={18} height={18} aria-hidden="true" className="lg-muted" />
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* ── Tournaments ── */}
      <section className="lg-gap" aria-labelledby="tournaments-heading">
        <div className="lg-head">
          <div>
            <h2 id="tournaments-heading" className="lg-h2">Tournaments</h2>
            <p className="lg-sub">Permanent club events with live standings and full match history.</p>
          </div>
        </div>

        {tournaments.length === 0 ? (
          <div className="lg-empty">
            <p className="lg-sub">No tournaments created yet. Admins can start a round robin or fixed-matches draw.</p>
          </div>
        ) : (
          <div className="lg-sessionlist">
            {tournaments.map((session) => (
              <Link key={session.id} to={`/play/${session.id}`} className="lg-sessionrow">
                <div className="lg-sessionrow__main">
                  <div className="lg-sessionrow__top">
                    <Trophy width={16} height={16} aria-hidden="true" />
                    <span className="lg-sessionrow__name">{session.name}</span>
                    <span className="lg-chip">{kindLabel(session.kind)}</span>
                    <span className="lg-chip">Bo{session.best_of}</span>
                    {session.has_knockouts && (
                      <span className="lg-chip">
                        {session.player_ids.length === 4 ? 'Final' : 'Knockouts'}
                      </span>
                    )}
                    {session.status === 'completed' && (
                      <span className="lg-chip lg-chip--win">Completed</span>
                    )}
                  </div>
                  <p className="lg-sessionrow__meta">
                    <span><Users width={14} height={14} aria-hidden="true" /> {session.player_ids.length} players</span>
                    {session.matches_per_player && (
                      <span>{session.matches_per_player} matches each</span>
                    )}
                    <span>
                      {new Date(session.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </span>
                  </p>
                </div>
                <ChevronRight width={18} height={18} aria-hidden="true" className="lg-muted" />
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
