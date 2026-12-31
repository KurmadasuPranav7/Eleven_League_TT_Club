import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArrowLeftRight, CheckCircle2, Dices, Minus, Plus, RotateCcw } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { completeSessionMatchSlot, fetchPlayers, recordMatch } from '../lib/clubApi'
import {
  evaluateMatchGames,
  getFirstServerForGame,
  getServeState,
  validateGameScore,
} from '../lib/ttRules'
import type { MatchGameInput, Player } from '../types/club'

const PRESET_FORMATS = [1, 3, 5, 7, 9] as const
type EntryMode = 'sheet' | 'live'
type Side = 'player1_points' | 'player2_points'

function TableTennisBatIcon({ light = false }: { light?: boolean }) {
  return (
    <svg
      className="lg-bat"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label="Serving"
    >
      <circle cx="10.5" cy="9.5" r="6.5" fill={light ? '#f7b267' : 'var(--lg-accent)'} />
      <path
        d="M15.1 14.1L20 19"
        stroke={light ? '#ffffff' : 'var(--lg-ink)'}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle
        cx="18.8"
        cy="6.2"
        r="2.1"
        fill={light ? '#ffffff' : '#ffffff'}
        stroke={light ? '#f7b267' : 'var(--lg-accent)'}
        strokeWidth="1.2"
      />
    </svg>
  )
}

function createEmptyGames(count: number): MatchGameInput[] {
  return Array.from({ length: count }, () => ({ player1_points: 0, player2_points: 0 }))
}

/**
 * Match console: a live scoreboard on top, setup beside a score sheet or referee pad.
 */
export function NewMatchPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { currentPlayer } = useAuth()

  const linkedSessionId = searchParams.get('session')
  const linkedSlotId = searchParams.get('slot')
  const presetP1 = searchParams.get('p1')
  const presetP2 = searchParams.get('p2')
  const presetBestOfParam = searchParams.get('bestOf')
  const presetBestOfNum = presetBestOfParam ? parseInt(presetBestOfParam, 10) : NaN
  const hasValidPresetBestOf =
    Number.isInteger(presetBestOfNum) && presetBestOfNum >= 1 && presetBestOfNum % 2 === 1

  const [players, setPlayers] = useState<Player[]>([])
  const [loadingPlayers, setLoadingPlayers] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [player1Id, setPlayer1Id] = useState('')
  const [player2Id, setPlayer2Id] = useState('')
  const [refereeOverride, setRefereeOverride] = useState<string | null>(null)
  const [bestOfPreset, setBestOfPreset] = useState<number | 'custom'>(() => {
    if (!hasValidPresetBestOf) return 3
    return (PRESET_FORMATS as readonly number[]).includes(presetBestOfNum)
      ? presetBestOfNum
      : 'custom'
  })
  const [customBestOf, setCustomBestOf] = useState(() =>
    hasValidPresetBestOf ? presetBestOfNum : 11,
  )
  const [entryMode, setEntryMode] = useState<EntryMode>(() =>
    linkedSessionId ? 'live' : 'sheet',
  )
  const [rawGames, setRawGames] = useState<MatchGameInput[]>(() =>
    createEmptyGames(hasValidPresetBestOf ? presetBestOfNum : 3),
  )
  const [activeLiveGameIdx, setActiveLiveGameIdx] = useState(0)
  const [game1FirstServer, setGame1FirstServer] = useState<1 | 2>(() =>
    Math.random() < 0.5 ? 1 : 2,
  )
  const [tossSource, setTossSource] = useState<'auto' | 'retoss' | 'manual'>('auto')
  const [firstServerOverrides, setFirstServerOverrides] = useState<Record<number, 1 | 2>>({})
  const [notes, setNotes] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetchPlayers()
      .then((list) => {
        if (!active) return
        setPlayers(list)
        if (list.length >= 2) {
          const validP1 = presetP1 && list.some((p) => p.id === presetP1) ? presetP1 : list[0].id
          const validP2 =
            presetP2 && presetP2 !== validP1 && list.some((p) => p.id === presetP2)
              ? presetP2
              : list.find((p) => p.id !== validP1)?.id ?? list[1].id
          setPlayer1Id(validP1)
          setPlayer2Id(validP2)
        }
      })
      .catch((err: unknown) => {
        if (!active) return
        setLoadError(err instanceof Error ? err.message : 'Could not load players.')
      })
      .finally(() => {
        if (active) setLoadingPlayers(false)
      })

    return () => { active = false }
  }, [presetP1, presetP2])

  const refereeId = refereeOverride !== null ? refereeOverride : (currentPlayer?.id ?? '')

  const effectiveBestOf = useMemo(() => {
    if (bestOfPreset !== 'custom') return bestOfPreset
    const clamped = Math.max(1, Math.min(21, customBestOf))
    return clamped % 2 === 1 ? clamped : clamped + 1
  }, [bestOfPreset, customBestOf])

  const games = useMemo(
    () =>
      Array.from(
        { length: effectiveBestOf },
        (_, i) => rawGames[i] ?? { player1_points: 0, player2_points: 0 },
      ),
    [rawGames, effectiveBestOf],
  )

  const safeLiveGameIdx = Math.min(activeLiveGameIdx, effectiveBestOf - 1)

  const progress = useMemo(
    () => evaluateMatchGames(games, effectiveBestOf),
    [games, effectiveBestOf],
  )

  const player1 = players.find((p) => p.id === player1Id)
  const player2 = players.find((p) => p.id === player2Id)
  const name1 = player1?.name ?? 'Player 1'
  const name2 = player2?.name ?? 'Player 2'

  const updateGamePoint = (index: number, side: Side, rawValue: string) => {
    const parsed = rawValue === '' ? 0 : Math.max(0, parseInt(rawValue, 10) || 0)
    setRawGames(() => games.map((g, i) => (i === index ? { ...g, [side]: parsed } : g)))
  }

  const adjustLivePoint = (side: Side, delta: 1 | -1) => {
    setRawGames(() =>
      games.map((g, i) => (i !== safeLiveGameIdx ? g : { ...g, [side]: Math.max(0, g[side] + delta) })),
    )
  }

  /**
   * Swap which side each player is on, so the on-screen left/right matches where
   * they stand. Scores travel with the players, so nothing already entered is lost.
   */
  const swapSides = () => {
    setPlayer1Id(player2Id)
    setPlayer2Id(player1Id)
    setGame1FirstServer((prev) => (prev === 1 ? 2 : 1))
    setFirstServerOverrides((prev) => {
      const next: Record<number, 1 | 2> = {}
      for (const [k, v] of Object.entries(prev)) {
        next[Number(k)] = v === 1 ? 2 : 1
      }
      return next
    })
    setRawGames(() =>
      games.map((g) => ({ player1_points: g.player2_points, player2_points: g.player1_points })),
    )
  }

  const liveGame = games[safeLiveGameIdx] ?? { player1_points: 0, player2_points: 0 }
  const liveGameCheck = validateGameScore(liveGame.player1_points, liveGame.player2_points)
  const liveLocked = progress.clinchedAtIndex !== null && safeLiveGameIdx > progress.clinchedAtIndex
  const defaultFirstServer = getFirstServerForGame(safeLiveGameIdx, game1FirstServer)
  const currentGameFirstServer = firstServerOverrides[safeLiveGameIdx] ?? defaultFirstServer
  const isFirstServerOverridden = firstServerOverrides[safeLiveGameIdx] !== undefined
  const serveState = getServeState(
    liveGame.player1_points,
    liveGame.player2_points,
    currentGameFirstServer,
  )
  const servingSlot =
    entryMode === 'live' && !liveGameCheck.valid && !liveLocked ? serveState.server : null
  const serverName = serveState.server === 1 ? name1 : name2
  const canChangeFirstServer =
    liveGame.player1_points === 0 && liveGame.player2_points === 0 && !liveLocked

  const setFirstServerForCurrentGame = (slot: 1 | 2) => {
    if (!canChangeFirstServer) return
    if (safeLiveGameIdx === 0) {
      setGame1FirstServer(slot)
      setTossSource('manual')
      setFirstServerOverrides((prev) => {
        if (!(0 in prev)) return prev
        const next = { ...prev }
        delete next[0]
        return next
      })
      return
    }
    setFirstServerOverrides((prev) => ({ ...prev, [safeLiveGameIdx]: slot }))
  }

  const randomizeGame1Toss = () => {
    if (!canChangeFirstServer || safeLiveGameIdx !== 0) return
    const next: 1 | 2 = Math.random() < 0.5 ? 1 : 2
    setGame1FirstServer(next)
    setTossSource('retoss')
    setFirstServerOverrides((prev) => {
      if (!(0 in prev)) return prev
      const copy = { ...prev }
      delete copy[0]
      return copy
    })
  }

  const clearCurrentGameOverride = () => {
    if (!canChangeFirstServer) return
    setFirstServerOverrides((prev) => {
      if (!(safeLiveGameIdx in prev)) return prev
      const next = { ...prev }
      delete next[safeLiveGameIdx]
      return next
    })
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitError(null)

    if (!player1Id || !player2Id) {
      setSubmitError('Select both Player 1 and Player 2.')
      return
    }
    if (player1Id === player2Id) {
      setSubmitError('Player 1 and Player 2 must be different people.')
      return
    }
    if (!progress.winnerSlot) {
      setSubmitError(
        `The match isn’t finished yet. The first player to ${progress.neededToWin} game win(s) takes it.`,
      )
      return
    }

    setSubmitting(true)
    try {
      const matchId = await recordMatch({
        player1Id,
        player2Id,
        refereeId: refereeId || null,
        bestOf: effectiveBestOf,
        games: progress.playedGames,
        notes,
      })
      if (linkedSlotId) {
        await completeSessionMatchSlot(linkedSlotId, matchId, linkedSessionId)
      }
      if (linkedSessionId) {
        navigate(`/play/${linkedSessionId}`, { state: { saved: true } })
      } else {
        navigate('/matches', { state: { saved: true } })
      }
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Could not save the match.')
    } finally {
      setSubmitting(false)
    }
  }

  if (loadingPlayers) {
    return (
      <div className="lg-page lg-skeleton" role="status">
        <span className="lg-sr">Loading club players…</span>
        <div className="lg-skel" style={{ height: '12rem' }} />
        <div className="lg-skel" style={{ height: '18rem' }} />
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="lg-page">
        <div className="lg-alert lg-alert--error" role="alert">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="lg-btn lg-btn--sm lg-alert__action"
          >
            Reload
          </button>
        </div>
      </div>
    )
  }

  if (players.length < 2) {
    return (
      <div className="lg-page">
        <div className="lg-gate">
          <h1 className="lg-h1">Two players needed</h1>
          <p className="lg-lede">
            Matches are recorded between signed-up members. Add another player to get started.
          </p>
          <Link to="/signup" className="lg-btn lg-btn--primary">Sign up a player</Link>
        </div>
      </div>
    )
  }

  const winnerName = progress.winnerSlot === 1 ? name1 : name2

  return (
    <form onSubmit={handleSubmit} className="lg-page" noValidate>
      <header style={{ marginBlockEnd: '1.5rem' }}>
        <h1 className="lg-h1">Record a match</h1>
        <p className="lg-sub">Games run to 11, win by 2.</p>
      </header>

      {/* ── Scoreboard ── */}
      <section className="lg-board lg-dark" aria-label="Match scoreboard">
        <div className="lg-board__row">
          <span className={`lg-board__name lg-board__name--a${progress.winnerSlot === 1 ? ' is-winner' : ''}`}>
            {name1}
            {servingSlot === 1 && (
              <>
                {' '}
                <TableTennisBatIcon light />
              </>
            )}
          </span>
          <span className="lg-board__score" aria-label={`${progress.p1GamesWon} games to ${progress.p2GamesWon}`}>
            {progress.p1GamesWon}<i>–</i>{progress.p2GamesWon}
          </span>
          <span className={`lg-board__name lg-board__name--b${progress.winnerSlot === 2 ? ' is-winner' : ''}`}>
            {servingSlot === 2 && (
              <>
                <TableTennisBatIcon light />
                {' '}
              </>
            )}
            {name2}
          </span>
        </div>
        <div className="lg-board__foot">
          <p className="lg-board__rule">
            Best of {effectiveBestOf}. First to {progress.neededToWin} game win{progress.neededToWin > 1 ? 's' : ''} takes the match.
          </p>
          <button
            type="button"
            className="lg-btn lg-btn--sm lg-btn--light"
            onClick={swapSides}
            disabled={!player1Id || !player2Id || submitting}
            aria-label={`Swap sides. ${name2} will be on the left and ${name1} on the right.`}
          >
            <ArrowLeftRight width={15} height={15} aria-hidden="true" />
            Swap sides
          </button>
        </div>
      </section>

      <div className="lg-console">
        {/* ── Setup ── */}
        <section className="lg-section" aria-labelledby="setup-heading">
          <h2 id="setup-heading" className="lg-h2" style={{ marginBlockEnd: '1.25rem' }}>Setup</h2>
          <div className="lg-stackform">
            <div>
              <label htmlFor="match-p1" className="lg-label">Player 1</label>
              <select
                id="match-p1"
                value={player1Id}
                onChange={(e) => setPlayer1Id(e.target.value)}
                className="lg-select"
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.id === player2Id}>
                    {p.name} ({p.expertise})
                  </option>
                ))}
              </select>
            </div>

            <div className="lg-swap">
              <button
                type="button"
                className="lg-btn lg-btn--sm"
                onClick={swapSides}
                disabled={!player1Id || !player2Id || submitting}
              >
                <ArrowLeftRight width={15} height={15} aria-hidden="true" />
                Swap players
              </button>
            </div>

            <div>
              <label htmlFor="match-p2" className="lg-label">Player 2</label>
              <select
                id="match-p2"
                value={player2Id}
                onChange={(e) => setPlayer2Id(e.target.value)}
                className="lg-select"
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.id === player1Id}>
                    {p.name} ({p.expertise})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="match-ref" className="lg-label">
                Referee <span className="lg-opt">(optional)</span>
              </label>
              <select
                id="match-ref"
                value={refereeId}
                onChange={(e) => setRefereeOverride(e.target.value)}
                className="lg-select"
              >
                <option value="">No referee</option>
                {players.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>

            <div>
              <span className="lg-label" id="format-label">Format (best of)</span>
              <div className="lg-pills" role="group" aria-labelledby="format-label">
                {PRESET_FORMATS.map((num) => (
                  <button
                    key={num}
                    type="button"
                    aria-pressed={bestOfPreset === num}
                    onClick={() => setBestOfPreset(num)}
                    className="lg-pill"
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={bestOfPreset === 'custom'}
                  onClick={() => setBestOfPreset('custom')}
                  className="lg-pill"
                >
                  Custom
                </button>
              </div>
              {bestOfPreset === 'custom' && (
                <div className="lg-inline" style={{ marginBlockStart: '0.75rem' }}>
                  <label htmlFor="custom-best-of" className="lg-label">Odd number, 1 to 21</label>
                  <input
                    id="custom-best-of"
                    type="number"
                    min={1}
                    max={21}
                    step={2}
                    value={customBestOf}
                    onChange={(e) => setCustomBestOf(parseInt(e.target.value, 10) || 1)}
                    className="lg-scoreinput"
                  />
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── Scoring ── */}
        <section className="lg-section" aria-labelledby="scoring-heading">
          <div className="lg-head">
            <h2 id="scoring-heading" className="lg-h2">Scores</h2>
            <div role="group" aria-label="Entry mode" className="lg-seg">
              <button type="button" aria-pressed={entryMode === 'sheet'} onClick={() => setEntryMode('sheet')}>
                Score sheet
              </button>
              <button type="button" aria-pressed={entryMode === 'live'} onClick={() => setEntryMode('live')}>
                Live referee
              </button>
            </div>
          </div>

          {progress.winnerSlot && (
            <div className="lg-alert lg-alert--success" role="status" style={{ marginBlockEnd: '1rem' }}>
              <CheckCircle2 width={18} height={18} aria-hidden="true" />
              <span>
                <strong>{winnerName}</strong> wins {progress.p1GamesWon}–{progress.p2GamesWon}. Any games
                after the clincher are ignored.
              </span>
            </div>
          )}

          {entryMode === 'live' && (
            <div>
              <div className="lg-head" style={{ marginBlockEnd: '0.5rem' }}>
                <div className="lg-pills" role="group" aria-label="Game">
                  {games.map((_, idx) => {
                    const isNullified =
                      progress.clinchedAtIndex !== null && idx > progress.clinchedAtIndex
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={isNullified}
                        aria-pressed={idx === safeLiveGameIdx}
                        onClick={() => setActiveLiveGameIdx(idx)}
                        className="lg-pill"
                      >
                        G{idx + 1}
                      </button>
                    )
                  })}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setRawGames(() =>
                      games.map((g, i) =>
                        i === safeLiveGameIdx ? { player1_points: 0, player2_points: 0 } : g,
                      ),
                    )
                  }
                  className="lg-btn lg-btn--sm"
                >
                  <RotateCcw width={14} height={14} aria-hidden="true" />
                  Reset game {safeLiveGameIdx + 1}
                </button>
              </div>

              <div className="lg-servebar" role="region" aria-label={`Serving order for game ${safeLiveGameIdx + 1}`}>
                <div className="lg-servebar__pick">
                  <span className="lg-servebar__label">
                    First serve (G{safeLiveGameIdx + 1})
                  </span>
                  <div className="lg-seg" role="group" aria-label="First server">
                    <button
                      type="button"
                      disabled={!canChangeFirstServer}
                      aria-pressed={currentGameFirstServer === 1}
                      onClick={() => setFirstServerForCurrentGame(1)}
                    >
                      {name1}
                    </button>
                    <button
                      type="button"
                      disabled={!canChangeFirstServer}
                      aria-pressed={currentGameFirstServer === 2}
                      onClick={() => setFirstServerForCurrentGame(2)}
                    >
                      {name2}
                    </button>
                  </div>
                  {safeLiveGameIdx === 0 && (
                    <button
                      type="button"
                      disabled={!canChangeFirstServer}
                      className="lg-btn lg-btn--sm"
                      onClick={randomizeGame1Toss}
                      title="Randomize who serves first in Game 1"
                    >
                      <Dices width={14} height={14} aria-hidden="true" />
                      Toss
                    </button>
                  )}
                  {safeLiveGameIdx > 0 && isFirstServerOverridden && (
                    <button
                      type="button"
                      disabled={!canChangeFirstServer}
                      className="lg-btn lg-btn--sm"
                      onClick={clearCurrentGameOverride}
                    >
                      Auto
                    </button>
                  )}
                </div>
                {servingSlot !== null ? (
                  <span className={`lg-servebar__meta${serveState.isDeuce ? ' is-deuce' : ''}`}>
                    {safeLiveGameIdx === 0 &&
                    liveGame.player1_points === 0 &&
                    liveGame.player2_points === 0 &&
                    tossSource !== 'manual'
                      ? `Toss: ${serverName} serves first`
                      : serveState.isDeuce
                        ? 'Deuce · 1 serve each'
                        : `Serve ${serveState.serveNumber} of ${serveState.servesPerTurn}`}
                  </span>
                ) : (
                  <span className="lg-servebar__meta">Game complete</span>
                )}
              </div>

              <p className="lg-sr" aria-live="polite">
                Game {safeLiveGameIdx + 1}: {name1} {liveGame.player1_points}, {name2} {liveGame.player2_points}.
                {servingSlot !== null ? ` ${serverName} serving.` : ''}
              </p>

              <div className="lg-pads">
                {([
                  { slot: 1, side: 'player1_points', name: name1, value: liveGame.player1_points },
                  { slot: 2, side: 'player2_points', name: name2, value: liveGame.player2_points },
                ] as const).map((pad) => {
                  const isServing = servingSlot === pad.slot
                  return (
                    <div key={pad.side} className={`lg-pad${isServing ? ' is-serving' : ''}`}>
                      <p className="lg-pad__name">
                        <span>{pad.name}</span>
                        {isServing && <TableTennisBatIcon />}
                      </p>
                      <span key={pad.value} className="lg-digit" aria-hidden="true">{pad.value}</span>
                      <div className="lg-pad__btns">
                        <button
                          type="button"
                          aria-label={`Subtract a point from ${pad.name}`}
                          onClick={() => adjustLivePoint(pad.side, -1)}
                          className="lg-btn lg-btn--icon"
                        >
                          <Minus width={18} height={18} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={liveLocked}
                          aria-label={`Add a point to ${pad.name}`}
                          onClick={() => adjustLivePoint(pad.side, 1)}
                          className="lg-btn lg-btn--primary"
                        >
                          <Plus width={18} height={18} aria-hidden="true" />
                          Point
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              {liveGameCheck.valid && !progress.winnerSlot && safeLiveGameIdx + 1 < effectiveBestOf && (
                <div className="lg-submitbar" style={{ marginBlock: '0 1rem' }}>
                  <button
                    type="button"
                    onClick={() => setActiveLiveGameIdx(safeLiveGameIdx + 1)}
                    className="lg-btn"
                  >
                    Start game {safeLiveGameIdx + 2}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Score sheet */}
          <div>
            {games.map((game, idx) => {
              const isNullified = progress.clinchedAtIndex !== null && idx > progress.clinchedAtIndex
              const gameError = progress.errors[idx]
              const gameResult = validateGameScore(game.player1_points, game.player2_points)

              return (
                <div key={idx} className={`lg-game${isNullified ? ' is-null' : ''}`}>
                  <div className="lg-game__info">
                    <span>Game {idx + 1}</span>
                    {isNullified ? (
                      <span className="lg-chip">Not played</span>
                    ) : gameResult.valid ? (
                      <span className="lg-chip lg-chip--win">
                        {gameResult.winner === 1 ? name1 : name2} wins
                      </span>
                    ) : null}
                    {!isNullified && gameError && (game.player1_points > 0 || game.player2_points > 0) && (
                      <span className="lg-game__err">{gameError}</span>
                    )}
                  </div>

                  <div className="lg-game__score">
                    <label htmlFor={`g-${idx}-p1`} className="lg-sr">
                      Game {idx + 1}, {name1} score
                    </label>
                    <input
                      id={`g-${idx}-p1`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      disabled={isNullified}
                      value={isNullified ? '' : game.player1_points}
                      onChange={(e) => updateGamePoint(idx, 'player1_points', e.target.value)}
                      className="lg-scoreinput"
                    />
                    <span aria-hidden="true">to</span>
                    <label htmlFor={`g-${idx}-p2`} className="lg-sr">
                      Game {idx + 1}, {name2} score
                    </label>
                    <input
                      id={`g-${idx}-p2`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      disabled={isNullified}
                      value={isNullified ? '' : game.player2_points}
                      onChange={(e) => updateGamePoint(idx, 'player2_points', e.target.value)}
                      className="lg-scoreinput"
                    />
                  </div>
                </div>
              )
            })}
          </div>

          <div style={{ marginBlockStart: '1.5rem' }}>
            <label htmlFor="match-notes" className="lg-label">
              Notes <span className="lg-opt">(optional)</span>
            </label>
            <input
              id="match-notes"
              type="text"
              maxLength={240}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Sunday evening challenge"
              className="lg-input"
            />
          </div>

          {submitError && (
            <div role="alert" className="lg-alert lg-alert--error" style={{ marginBlockStart: '1rem' }}>
              {submitError}
            </div>
          )}

          <div className="lg-submitbar">
            <Link to="/matches" className="lg-btn">Cancel</Link>
            <button
              type="submit"
              disabled={submitting || !progress.winnerSlot}
              className="lg-btn lg-btn--primary"
            >
              {submitting ? 'Saving…' : 'Save match'}
            </button>
          </div>
          {!progress.winnerSlot && (
            <p className="lg-hint" style={{ textAlign: 'right' }}>
              Save unlocks once one player has won the match.
            </p>
          )}
        </section>
      </div>
    </form>
  )
}