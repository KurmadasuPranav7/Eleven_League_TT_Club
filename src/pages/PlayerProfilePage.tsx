import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { CheckCircle2, Edit3, Save, X } from 'lucide-react'
import { ExpertiseBadge } from '../components/ExpertiseBadge'
import { EloHistoryChart } from '../components/EloHistoryChart'
import { TournamentTitlesBadge } from '../components/TournamentTitlesBadge'
import { useAuth } from '../context/useAuth'
import {
  fetchAdminContacts,
  fetchClubSessions,
  fetchMatches,
  fetchPlayers,
  fetchTournamentSessionMatches,
  updateOwnProfile,
} from '../lib/clubApi'
import { computeTournamentWins } from '../lib/scheduler'
import {
  computeHeadToHead,
  computeLeaderboard,
  getPlayedGames,
} from '../lib/ttRules'
import { PROVISIONAL_BELOW, eloDelta, formatDelta } from '../lib/elo'
import type {
  ClubSession,
  ClubSessionMatch,
  ExpertiseLevel,
  Match,
  Player,
  PlayStyle,
  VisitFrequency,
} from '../types/club'

const EXPERTISE_OPTIONS: ExpertiseLevel[] = ['Beginner', 'Intermediate', 'Advanced', 'Club Pro']

const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
const diffClass = (n: number) => (n > 0 ? 'lg-win' : n < 0 ? 'lg-lose' : 'lg-muted')

/**
 * Player profile: name-led header, career sheet, head-to-head table, recent form, self-edit.
 */
export function PlayerProfilePage() {
  const { id } = useParams<{ id: string }>()
  const { currentPlayer, refreshCurrentPlayer } = useAuth()

  const [players, setPlayers] = useState<Player[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [sessions, setSessions] = useState<ClubSession[]>([])
  const [sessionMatches, setSessionMatches] = useState<ClubSessionMatch[]>([])
  const [adminPhoneEntry, setAdminPhoneEntry] = useState<{
    playerId: string
    phone: string | null
  } | null>(null)
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [editExpertise, setEditExpertise] = useState<ExpertiseLevel>('Intermediate')
  const [editStyle, setEditStyle] = useState<PlayStyle | ''>('')
  const [editVisit, setEditVisit] = useState<VisitFrequency | ''>('')
  const [editBio, setEditBio] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([fetchPlayers(), fetchMatches()])
      .then(async ([p, m]) => {
        if (!active) return
        setPlayers(p)
        setMatches(m)
        try {
          const allSessions = await fetchClubSessions()
          const tournamentIds = allSessions.filter((s) => s.kind !== 'casual').map((s) => s.id)
          const slots = await fetchTournamentSessionMatches(tournamentIds)
          if (!active) return
          setSessions(allSessions)
          setSessionMatches(slots)
        } catch {
          if (!active) return
          setSessions([])
          setSessionMatches([])
        }
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not load this profile.')
      })
      .finally(() => {
        if (active) setLoadedId(id ?? '')
      })

    return () => { active = false }
  }, [id, attempt])

  useEffect(() => {
    if (!id || currentPlayer?.role !== 'admin') return
    let active = true
    fetchAdminContacts()
      .then((map) => {
        if (active) setAdminPhoneEntry({ playerId: id, phone: map.get(id) ?? null })
      })
      .catch(() => {
        if (active) setAdminPhoneEntry({ playerId: id, phone: null })
      })

    return () => { active = false }
  }, [id, currentPlayer?.role])

  useEffect(() => {
    if (!saved) return
    const t = window.setTimeout(() => setSaved(false), 4500)
    return () => window.clearTimeout(t)
  }, [saved])

  const retry = () => {
    setError(null)
    setLoadedId(null)
    setAttempt((a) => a + 1)
  }

  const loading = loadedId !== (id ?? '')
  const adminPhone =
    currentPlayer?.role === 'admin' && adminPhoneEntry && adminPhoneEntry.playerId === id
      ? adminPhoneEntry.phone
      : null

  const player = useMemo(() => players.find((p) => p.id === id) ?? null, [players, id])
  const isOwnProfile = Boolean(currentPlayer && player && currentPlayer.id === player.id)

  const careerStats = useMemo(() => {
    if (!player) return null
    return computeLeaderboard(players, matches).find((s) => s.player.id === player.id) ?? null
  }, [player, players, matches])

  const eloStanding = useMemo(() => {
    if (!player || player.matches_played === 0) return null
    const ranked = players.filter((p) => p.matches_played > 0)
    return { rank: ranked.filter((p) => Number(p.elo) > Number(player.elo)).length + 1, total: ranked.length }
  }, [player, players])

  const headToHeadRows = useMemo(() => {
    if (!player) return []
    return computeHeadToHead(player.id, players, matches)
  }, [player, players, matches])

  const recentMatches = useMemo(() => {
    if (!player) return []
    return matches
      .filter((m) => m.player1_id === player.id || m.player2_id === player.id)
      .slice(0, 10)
  }, [player, matches])

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players])

  const tournamentWins = useMemo(() => {
    if (!player) return 0
    const matchesById = new Map(matches.map((m) => [m.id, m]))
    return computeTournamentWins(sessions, sessionMatches, players, matchesById).get(player.id) ?? 0
  }, [player, sessions, sessionMatches, players, matches])

  const startEdit = () => {
    if (!player) return
    setEditName(player.name)
    setEditExpertise(player.expertise)
    setEditStyle(player.play_style ?? '')
    setEditVisit(player.visit_frequency ?? '')
    setEditBio(player.bio ?? '')
    setSaveError(null)
    setSaved(false)
    setEditing(true)
  }

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    if (!player || !isOwnProfile) return
    if (editName.trim().length < 2) {
      setSaveError('Name must be at least 2 characters.')
      return
    }

    setSaving(true)
    setSaveError(null)
    try {
      const updated = await updateOwnProfile({
        playerId: player.id,
        name: editName,
        expertise: editExpertise,
        playStyle: editStyle || null,
        visitFrequency: editVisit || null,
        bio: editBio || null,
      })
      setPlayers((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      await refreshCurrentPlayer()
      setEditing(false)
      setSaved(true)
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Could not update your profile.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="lg-page lg-skeleton" role="status">
        <span className="lg-sr">Loading player profile…</span>
        <div className="lg-skel" style={{ height: '7rem' }} />
        <div className="lg-skel" style={{ height: '6rem' }} />
        <div className="lg-skel" />
        <div className="lg-skel" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="lg-page">
        <div className="lg-alert lg-alert--error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={retry} className="lg-btn lg-btn--sm lg-alert__action">
            Try again
          </button>
        </div>
      </div>
    )
  }

  if (!player || !careerStats) {
    return (
      <div className="lg-page">
        <div className="lg-gate">
          <h1 className="lg-h1">Player not found</h1>
          <p className="lg-lede">This profile doesn’t exist, or the member has left the club.</p>
          <Link to="/" className="lg-btn lg-btn--primary">Back to standings</Link>
        </div>
      </div>
    )
  }

  const facts: { label: string; value: string }[] = []
  if (player.play_style) facts.push({ label: 'Grip', value: player.play_style })
  if (player.visit_frequency) facts.push({ label: 'Plays', value: player.visit_frequency })
  if (currentPlayer?.role === 'admin' && adminPhone) facts.push({ label: 'Phone (admin only)', value: adminPhone })

  return (
    <div className="lg-page">
      {/* ── Header ── */}
      <header className="lg-phead">
        <div>
          <h1 className="lg-h1">{player.name}</h1>
          <div className="lg-phead__tags">
            <ExpertiseBadge level={player.expertise} />
            <TournamentTitlesBadge count={tournamentWins} showLabel />
            {player.role === 'admin' && <span className="lg-chip lg-chip--dark">Admin</span>}
          </div>
          {facts.length > 0 && (
            <dl className="lg-facts">
              {facts.map((f) => (
                <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {player.bio && <p className="lg-bio">{player.bio}</p>}
        </div>

        {isOwnProfile && !editing && (
          <button type="button" onClick={startEdit} className="lg-btn">
            <Edit3 width={15} height={15} aria-hidden="true" />
            Edit profile
          </button>
        )}
      </header>

      {saved && (
        <div className="lg-alert lg-alert--success" role="status" style={{ marginBlockEnd: '1.5rem' }}>
          <CheckCircle2 width={18} height={18} aria-hidden="true" />
          <span>Profile updated.</span>
        </div>
      )}

      {/* ── Edit form ── */}
      {editing && isOwnProfile && (
        <form onSubmit={handleSave} className="lg-formrule lg-form" aria-label="Edit your profile">
          <div className="lg-field-row">
            <div>
              <label htmlFor="edit-name" className="lg-label">Name</label>
              <input
                id="edit-name"
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="lg-input"
              />
            </div>
            <div>
              <label htmlFor="edit-expertise" className="lg-label">Level</label>
              <select
                id="edit-expertise"
                value={editExpertise}
                onChange={(e) => setEditExpertise(e.target.value as ExpertiseLevel)}
                className="lg-select"
              >
                {EXPERTISE_OPTIONS.map((level) => (
                  <option key={level} value={level}>{level}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="edit-style" className="lg-label">Grip</label>
              <select
                id="edit-style"
                value={editStyle}
                onChange={(e) => setEditStyle(e.target.value as PlayStyle | '')}
                className="lg-select"
              >
                <option value="">Not specified</option>
                <option value="Shakehand">Shakehand</option>
                <option value="Penhold">Penhold</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="edit-visit" className="lg-label">How often you play</label>
              <select
                id="edit-visit"
                value={editVisit}
                onChange={(e) => setEditVisit(e.target.value as VisitFrequency | '')}
                className="lg-select"
              >
                <option value="">Not specified</option>
                <option value="Daily">Daily</option>
                <option value="Weekly">Weekly</option>
                <option value="Weekends">Weekends</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="edit-bio" className="lg-label">Bio or paddle setup</label>
            <input
              id="edit-bio"
              type="text"
              maxLength={240}
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              placeholder="e.g. Fast forehand loop, weekday evenings"
              className="lg-input"
            />
          </div>

          {saveError && <div role="alert" className="lg-alert lg-alert--error">{saveError}</div>}

          <div className="lg-actions">
            <button type="submit" disabled={saving} className="lg-btn lg-btn--primary">
              <Save width={15} height={15} aria-hidden="true" />
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="lg-btn">
              <X width={15} height={15} aria-hidden="true" />
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* ── Career sheet ── */}
      <section className="lg-sheet" aria-label="Career statistics">
        <div className="lg-sheet__cell lg-sheet__cell--lead">
          <p className="lg-sheet__label">ELO rating</p>
          <p className="lg-sheet__val">{Math.round(Number(player.elo))}</p>
          <p className="lg-sheet__note">
            {eloStanding ? `Rank ${eloStanding.rank} of ${eloStanding.total}` : 'Unranked until the first match'}
            {player.matches_played > 0 && player.matches_played < PROVISIONAL_BELOW && ' · provisional'}
          </p>
        </div>
        <div className="lg-sheet__cell">
          <p className="lg-sheet__label">Match record</p>
          <p className="lg-sheet__val">{careerStats.matchesWon}–{careerStats.matchesLost}</p>
          <p className="lg-sheet__note">
            {careerStats.matchesPlayed > 0
              ? `${careerStats.winRate.toFixed(1)}% win rate`
              : 'No matches yet'}
          </p>
        </div>
        <div className="lg-sheet__cell">
          <p className="lg-sheet__label">Points won / lost</p>
          <p className="lg-sheet__val">{careerStats.pointsScored}/{careerStats.pointsLost}</p>
          <p className={`lg-sheet__note ${diffClass(careerStats.pointDiff)}`}>
            {signed(careerStats.pointDiff)} difference
          </p>
        </div>
        <div className="lg-sheet__cell">
          <p className="lg-sheet__label">Games</p>
          <p className="lg-sheet__val">{careerStats.gamesWon}–{careerStats.gamesLost}</p>
          <p className="lg-sheet__note">Played games only</p>
        </div>
        <div className="lg-sheet__cell">
          <p className="lg-sheet__label">Wins by format</p>
          <p className="lg-sheet__val">{careerStats.oneGameWins + careerStats.threeGameWins + careerStats.fiveGameWins + careerStats.otherFormatWins}</p>
          <p className="lg-sheet__note">
            1G {careerStats.oneGameWins}, 3G {careerStats.threeGameWins}, 5G {careerStats.fiveGameWins}
            {careerStats.otherFormatWins > 0 && `, 7+ ${careerStats.otherFormatWins}`}
          </p>
        </div>
        <div className="lg-sheet__cell">
          <p className="lg-sheet__label">Tournaments won</p>
          <p className="lg-sheet__val">{tournamentWins}</p>
          <p className="lg-sheet__note">
            {tournamentWins === 0
              ? 'No titles yet'
              : tournamentWins === 1
                ? '1 championship'
                : `${tournamentWins} championships`}
          </p>
        </div>
      </section>

      {/* ── ELO history ── */}
      <EloHistoryChart
        playerId={player.id}
        playerName={player.name}
        matches={matches}
        playerMap={playerMap}
      />

      {/* ── Head-to-head ── */}
      <section className="lg-gap" aria-labelledby="h2h-heading">
        <div className="lg-head">
          <div>
            <h2 id="h2h-heading" className="lg-h2">Head to head</h2>
            <p className="lg-sub">{player.name}’s record against every other member.</p>
          </div>
        </div>

        {headToHeadRows.length === 0 ? (
          <div className="lg-empty">
            <p className="lg-sub">No other players yet. Records appear once someone else joins.</p>
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-labelledby="h2h-caption" className="lg-tablewrap">
            <table className="lg-table lg-stack">
              <caption id="h2h-caption" className="lg-sr">
                Head-to-head statistics for {player.name}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Opponent</th>
                  <th scope="col">Played</th>
                  <th scope="col">Won</th>
                  <th scope="col">Lost</th>
                  <th scope="col">Win %</th>
                  <th scope="col">Loss %</th>
                  <th scope="col">Pts won</th>
                  <th scope="col">Pts lost</th>
                  <th scope="col">+/−</th>
                  <th scope="col">Games</th>
                  <th scope="col">Streak</th>
                </tr>
              </thead>
              <tbody>
                {headToHeadRows.map((row) => (
                  <tr key={row.opponent.id}>
                    <th scope="row">
                      <Link to={`/players/${row.opponent.id}`} className="lg-player__name">
                        {row.opponent.name}
                      </Link>
                    </th>
                    <td data-label="Played">{row.matchesPlayed}</td>
                    <td data-label="Won" className="lg-win"><strong>{row.wins}</strong></td>
                    <td data-label="Lost" className="lg-lose">{row.losses}</td>
                    <td data-label="Win %">
                      {row.matchesPlayed > 0 ? (
                        <>
                          {row.winPercentage.toFixed(1)}%
                          <span className="lg-meter" aria-hidden="true">
                            <i style={{ width: `${Math.min(100, Math.max(0, row.winPercentage))}%` }} />
                          </span>
                        </>
                      ) : '—'}
                    </td>
                    <td data-label="Loss %">{row.matchesPlayed > 0 ? `${row.lossPercentage.toFixed(1)}%` : '—'}</td>
                    <td data-label="Pts won" className="lg-win">{row.pointsWon}</td>
                    <td data-label="Pts lost" className="lg-lose">{row.pointsLost}</td>
                    <td data-label="+/−" className={diffClass(row.pointDiff)}>{signed(row.pointDiff)}</td>
                    <td data-label="Games">{row.gamesWon}–{row.gamesLost}</td>
                    <td data-label="Streak"><strong>{row.currentStreak}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── Recent matches ── */}
      <section className="lg-gap" aria-labelledby="recent-heading">
        <div className="lg-head">
          <h2 id="recent-heading" className="lg-h2">Recent matches</h2>
        </div>

        {recentMatches.length === 0 ? (
          <div className="lg-empty">
            <p className="lg-sub">{player.name} hasn’t played a recorded match yet.</p>
            {isOwnProfile && (
              <Link to="/matches/new" className="lg-btn lg-btn--primary">Record your first match</Link>
            )}
          </div>
        ) : (
          <ul className="lg-recent">
            {recentMatches.map((match) => {
              const isP1 = match.player1_id === player.id
              const opponentId = isP1 ? match.player2_id : match.player1_id
              const opponent = playerMap.get(opponentId)
              const didWin = match.winner_id === player.id
              const playedGames = getPlayedGames(match)
              const delta = isP1
                ? eloDelta(match.player1_elo_before, match.player1_elo_after)
                : eloDelta(match.player2_elo_before, match.player2_elo_after)

              return (
                <li key={match.id} className={didWin ? 'is-win' : 'is-loss'}>
                  <div className="lg-recent__who">
                    <span className={`lg-chip ${didWin ? 'lg-chip--win' : 'lg-chip--loss'}`}>
                      {didWin ? 'Win' : 'Loss'}
                    </span>
                    <span>
                      vs <Link to={`/players/${opponentId}`}>{opponent?.name ?? 'Unknown'}</Link>
                    </span>
                    <span className="lg-muted">Best of {match.best_of}</span>
                    {delta !== null && (
                      <span className={`cl-elo cl-elo--${delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}`}>
                        {formatDelta(delta)} ELO
                      </span>
                    )}
                  </div>

                  <div className="lg-match__chips" style={{ margin: 0 }}>
                    {playedGames.map((g) => (
                      <span key={g.id} className="lg-score">
                        {isP1 ? `${g.player1_points}–${g.player2_points}` : `${g.player2_points}–${g.player1_points}`}
                      </span>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}