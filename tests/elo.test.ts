import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildEloHistory,
  filterEloHistoryByPeriod,
  type EloMatchLike,
} from '../src/lib/elo.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const NOW = new Date('2026-12-20T12:00:00Z').getTime()

function makeMatch(
  id: string,
  daysAgo: number,
  p1Before: number | null,
  p1After: number | null,
  winnerId = 'p1',
): EloMatchLike {
  return {
    id,
    player1_id: 'p1',
    player2_id: 'p2',
    winner_id: winnerId,
    played_at: new Date(NOW - daysAgo * DAY_MS).toISOString(),
    player1_elo_before: p1Before,
    player1_elo_after: p1After,
    player2_elo_before: p1Before == null ? null : 1200,
    player2_elo_after: p1After == null ? null : 1200,
  }
}

test('buildEloHistory sorts chronologically, emits starting point, and skips pre-ELO matches', () => {
  const matches: EloMatchLike[] = [
    makeMatch('m-pre', 100, null, null, 'p1'),
    makeMatch('m-2', 10, 1216, 1204, 'p2'),
    makeMatch('m-1', 40, 1200, 1216, 'p1'),
    makeMatch('m-3', 2, 1204, 1220, 'p1'),
  ]

  const history = buildEloHistory('p1', matches)
  assert.equal(history.length, 4)

  assert.equal(history[0].isStart, true)
  assert.equal(history[0].elo, 1200)
  assert.equal(history[0].delta, null)

  assert.equal(history[1].matchId, 'm-1')
  assert.equal(history[1].elo, 1216)
  assert.equal(history[1].delta, 16)
  assert.equal(history[1].didWin, true)

  assert.equal(history[2].matchId, 'm-2')
  assert.equal(history[2].elo, 1204)
  assert.equal(history[2].delta, -12)
  assert.equal(history[2].didWin, false)

  assert.equal(history[3].matchId, 'm-3')
  assert.equal(history[3].elo, 1220)
  assert.equal(history[3].delta, 16)
})

test('filterEloHistoryByPeriod anchors to last rating before the window and returns empty when none match', () => {
  const history = buildEloHistory('p1', [
    makeMatch('m-1', 50, 1200, 1215, 'p1'),
    makeMatch('m-2', 20, 1215, 1205, 'p2'),
    makeMatch('m-3', 3, 1205, 1225, 'p1'),
  ])

  const last7 = filterEloHistoryByPeriod(history, '7d', NOW)
  assert.equal(last7.length, 2)
  assert.equal(last7[0].isStart, true)
  assert.equal(last7[0].elo, 1205) // anchored to m-2
  assert.equal(last7[1].matchId, 'm-3')
  assert.equal(last7[1].elo, 1225)

  const last30 = filterEloHistoryByPeriod(history, '30d', NOW)
  assert.equal(last30.length, 3)
  assert.equal(last30[0].elo, 1215) // anchored to m-1

  const all = filterEloHistoryByPeriod(history, 'all', NOW)
  assert.equal(all.length, 4)

  const oldOnly = buildEloHistory('p1', [makeMatch('m-old', 120, 1200, 1210, 'p1')])
  assert.deepEqual(filterEloHistoryByPeriod(oldOnly, '7d', NOW), [])
})
