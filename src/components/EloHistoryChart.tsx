import { useId, useMemo, useState } from 'react'
import {
  buildEloHistory,
  filterEloHistoryByPeriod,
  formatDelta,
  type EloPeriod,
} from '../lib/elo'
import type { Match, Player } from '../types/club'

interface EloHistoryChartProps {
  playerId: string
  playerName: string
  matches: Match[]
  playerMap: Map<string, Player>
}

const PERIOD_OPTIONS: Array<{ value: EloPeriod; label: string; emptyLabel: string }> = [
  { value: '7d', label: '7D', emptyLabel: 'the last 7 days' },
  { value: '30d', label: '30D', emptyLabel: 'the last 30 days' },
  { value: '90d', label: '90D', emptyLabel: 'the last 90 days' },
  { value: 'all', label: 'All', emptyLabel: 'all time' },
]

const SVG_W = 720
const SVG_H = 230
const PAD = { top: 20, right: 20, bottom: 32, left: 52 }
const INNER_W = SVG_W - PAD.left - PAD.right
const INNER_H = SVG_H - PAD.top - PAD.bottom

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

function formatFullDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function computeYTicks(minVal: number, maxVal: number): { yMin: number; yMax: number; ticks: number[] } {
  const spread = maxVal - minVal
  const padding = spread === 0 ? 20 : Math.max(10, Math.ceil(spread * 0.16))
  const rawMin = minVal - padding
  const rawMax = maxVal + padding
  const step = Math.max(5, Math.ceil((rawMax - rawMin) / 4 / 5) * 5)
  const yMin = Math.floor(rawMin / step) * step
  const yMax = Math.ceil(rawMax / step) * step

  const ticks: number[] = []
  for (let v = yMin; v <= yMax; v += step) {
    ticks.push(v)
  }
  return { yMin, yMax, ticks }
}

/**
 * Zero-dependency responsive SVG chart displaying a player's ELO rating changes over time.
 */
export function EloHistoryChart({
  playerId,
  playerName,
  matches,
  playerMap,
}: EloHistoryChartProps) {
  const [period, setPeriod] = useState<EloPeriod>('all')
  const [activeIdx, setActiveIdx] = useState<number | null>(null)
  const gradientId = useId()

  const fullHistory = useMemo(
    () => buildEloHistory(playerId, matches),
    [playerId, matches],
  )

  const points = useMemo(
    () => filterEloHistoryByPeriod(fullHistory, period),
    [fullHistory, period],
  )

  const summary = useMemo(() => {
    if (points.length === 0) return null
    const values = points.map((p) => p.elo)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const start = points[0].elo
    const end = points[points.length - 1].elo
    return { min, max, start, end, net: end - start }
  }, [points])

  const chart = useMemo(() => {
    if (points.length === 0 || !summary) return null
    const { yMin, yMax, ticks } = computeYTicks(summary.min, summary.max)
    const ySpan = yMax - yMin || 1
    const count = points.length

    const coords = points.map((pt, i) => {
      const x = count === 1 ? PAD.left + INNER_W / 2 : PAD.left + (i / (count - 1)) * INNER_W
      const y = PAD.top + (1 - (pt.elo - yMin) / ySpan) * INNER_H
      return { pt, x, y }
    })

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ')

    const areaPath =
      coords.length > 1
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(PAD.top + INNER_H).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(PAD.top + INNER_H).toFixed(1)} Z`
        : ''

    const baselineY = PAD.top + (1 - (summary.start - yMin) / ySpan) * INNER_H

    const xLabelIndices =
      coords.length <= 2
        ? coords.map((_, i) => i)
        : [0, Math.floor((coords.length - 1) / 2), coords.length - 1]

    return { yMin, yMax, ticks, coords, linePath, areaPath, baselineY, xLabelIndices }
  }, [points, summary])

  const activePoint = activeIdx !== null && chart ? chart.coords[activeIdx] ?? null : null
  const activePeriodMeta = PERIOD_OPTIONS.find((o) => o.value === period) ?? PERIOD_OPTIONS[3]

  const netTone =
    summary && summary.net > 0 ? 'lg-win' : summary && summary.net < 0 ? 'lg-lose' : 'lg-muted'

  return (
    <section className="lg-gap" aria-labelledby="elo-history-heading">
      <div className="lg-head">
        <div>
          <h2 id="elo-history-heading" className="lg-h2">ELO history</h2>
          {summary ? (
            <p className="lg-sub lg-num">
              Peak {summary.max} · Low {summary.min} ·{' '}
              <span className={netTone}>{formatDelta(summary.net)}</span>{' '}
              {period === 'all' ? 'all time' : `last ${activePeriodMeta.label}`}
            </p>
          ) : (
            <p className="lg-sub">Rating changes across played matches.</p>
          )}
        </div>

        <div role="group" aria-label="ELO history period" className="lg-seg">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={period === opt.value}
              onClick={() => {
                setPeriod(opt.value)
                setActiveIdx(null)
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {!chart ? (
        <div className="lg-empty">
          <p className="lg-sub">
            {fullHistory.length === 0
              ? 'No rated matches yet. Play a match to start tracking ELO.'
              : `No rated matches in ${activePeriodMeta.emptyLabel}.`}
          </p>
        </div>
      ) : (
        <div className="lg-chartcard">
          <div className="lg-chartwrap" onMouseLeave={() => setActiveIdx(null)}>
            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="lg-chart"
              role="img"
              aria-label={`ELO history for ${playerName}: started at ${summary?.start}, currently ${summary?.end} (${formatDelta(summary?.net ?? 0)}).`}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--lg-accent)" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="var(--lg-accent)" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Horizontal gridlines + Y-axis labels */}
              {chart.ticks.map((tick) => {
                const y = PAD.top + (1 - (tick - chart.yMin) / (chart.yMax - chart.yMin || 1)) * INNER_H
                return (
                  <g key={tick}>
                    <line
                      x1={PAD.left}
                      y1={y}
                      x2={PAD.left + INNER_W}
                      y2={y}
                      className="lg-chart__grid"
                    />
                    <text
                      x={PAD.left - 10}
                      y={y + 4}
                      textAnchor="end"
                      className="lg-chart__axis"
                    >
                      {tick}
                    </text>
                  </g>
                )
              })}

              {/* Starting-rating dashed baseline */}
              <line
                x1={PAD.left}
                y1={chart.baselineY}
                x2={PAD.left + INNER_W}
                y2={chart.baselineY}
                className="lg-chart__baseline"
              />

              {/* Area fill */}
              {chart.areaPath && (
                <path d={chart.areaPath} fill={`url(#${gradientId})`} />
              )}

              {/* Rating line */}
              <path d={chart.linePath} className="lg-chart__line" />

              {/* Crosshair for hovered/focused point */}
              {activePoint && (
                <line
                  x1={activePoint.x}
                  y1={PAD.top}
                  x2={activePoint.x}
                  y2={PAD.top + INNER_H}
                  className="lg-chart__crosshair"
                />
              )}

              {/* Interactive data points */}
              {chart.coords.map(({ pt, x, y }, idx) => {
                const isActive = activeIdx === idx
                const opponent = pt.opponentId ? playerMap.get(pt.opponentId)?.name ?? 'Unknown' : null
                const label = pt.isStart
                  ? `Starting rating on ${formatFullDate(pt.date)}: ${pt.elo}`
                  : `${formatFullDate(pt.date)} vs ${opponent}: ${pt.elo} (${formatDelta(pt.delta ?? 0)})`
                const tone = pt.isStart
                  ? 'start'
                  : pt.didWin
                    ? 'win'
                    : 'lose'

                return (
                  <circle
                    key={pt.id}
                    cx={x}
                    cy={y}
                    r={isActive ? 6 : 4}
                    className={`lg-chart__dot lg-chart__dot--${tone}${isActive ? ' is-active' : ''}`}
                    tabIndex={0}
                    role="button"
                    aria-label={label}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onFocus={() => setActiveIdx(idx)}
                    onBlur={() => setActiveIdx(null)}
                  />
                )
              })}

              {/* X-axis date labels */}
              {chart.xLabelIndices.map((idx, pos) => {
                const c = chart.coords[idx]
                const anchor =
                  chart.xLabelIndices.length > 1 && pos === 0
                    ? 'start'
                    : chart.xLabelIndices.length > 1 && pos === chart.xLabelIndices.length - 1
                      ? 'end'
                      : 'middle'
                return (
                  <text
                    key={`${c.pt.id}-${pos}`}
                    x={c.x}
                    y={SVG_H - 8}
                    textAnchor={anchor}
                    className="lg-chart__axis"
                  >
                    {formatShortDate(c.pt.date)}
                  </text>
                )
              })}
            </svg>

            {activePoint && (
              <div
                className="lg-chart__tooltip"
                role="status"
                style={{
                  left: `${(activePoint.x / SVG_W) * 100}%`,
                  top: `${(activePoint.y / SVG_H) * 100}%`,
                  transform:
                    activePoint.x / SVG_W > 0.72
                      ? 'translate(calc(-100% - 10px), -50%)'
                      : activePoint.x / SVG_W < 0.28
                        ? 'translate(10px, -50%)'
                        : 'translate(-50%, calc(-100% - 12px))',
                }}
              >
                <p className="lg-chart__tiprating lg-num">
                  {activePoint.pt.elo}
                  {!activePoint.pt.isStart && activePoint.pt.delta !== null && (
                    <span
                      className={
                        activePoint.pt.delta > 0
                          ? 'lg-win'
                          : activePoint.pt.delta < 0
                            ? 'lg-lose'
                            : 'lg-muted'
                      }
                    >
                      {' '}
                      {formatDelta(activePoint.pt.delta)}
                    </span>
                  )}
                </p>
                <p className="lg-chart__tipmeta">
                  {activePoint.pt.isStart
                    ? 'Starting rating'
                    : `${activePoint.pt.didWin ? 'Won' : 'Lost'} vs ${playerMap.get(activePoint.pt.opponentId ?? '')?.name ?? 'Unknown'}`}
                </p>
                <p className="lg-chart__tipdate">{formatFullDate(activePoint.pt.date)}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
