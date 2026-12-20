import assert from 'node:assert/strict'
import test from 'node:test'
import {
  generateFixedMatchPairs,
  generateRoundRobinPairs,
  orderMatchesForFairRest,
  validateFixedMatchesDraw,
} from '../src/lib/scheduler.ts'

// Simple deterministic PRNG for reproducible tests.
function makeRng(seed = 42) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

test('generateRoundRobinPairs creates n*(n-1)/2 unique pairings and flips sides on even cycles', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const cycle1 = generateRoundRobinPairs(ids, 1)
  assert.equal(cycle1.length, 10)

  const cycle2 = generateRoundRobinPairs(ids, 2)
  assert.equal(cycle2.length, 10)
  assert.equal(cycle1[0].player1Id, cycle2[0].player2Id)
  assert.equal(cycle1[0].player2Id, cycle2[0].player1Id)
})

test('orderMatchesForFairRest eliminates back-to-back games for 4, 5, and 6 players', () => {
  for (const n of [4, 5, 6]) {
    const ids = Array.from({ length: n }, (_, i) => `p${i + 1}`)
    const pairs = generateRoundRobinPairs(ids, 1)
    const ordered = orderMatchesForFairRest(pairs, [], makeRng(n * 17))
    assert.equal(ordered.length, pairs.length)

    for (let i = 1; i < ordered.length; i++) {
      const prev = new Set([ordered[i - 1].player1Id, ordered[i - 1].player2Id])
      assert.equal(
        prev.has(ordered[i].player1Id),
        false,
        `n=${n}: ${ordered[i].player1Id} played back-to-back at slot ${i}`,
      )
      assert.equal(
        prev.has(ordered[i].player2Id),
        false,
        `n=${n}: ${ordered[i].player2Id} played back-to-back at slot ${i}`,
      )
    }
  }
})

test('generateFixedMatchPairs assigns exact match counts and validates odd parity', () => {
  assert.ok(validateFixedMatchesDraw(5, 3) !== null) // 15 is odd
  assert.equal(validateFixedMatchesDraw(10, 3), null)
  assert.equal(validateFixedMatchesDraw(10, 4), null)
  assert.ok(validateFixedMatchesDraw(4, 4) !== null) // k >= n

  const ids = Array.from({ length: 10 }, (_, i) => `p${i + 1}`)
  for (const k of [2, 3, 4]) {
    const pairs = generateFixedMatchPairs(ids, k, makeRng(100 + k))
    assert.equal(pairs.length, (10 * k) / 2)

    const counts = new Map<string, number>()
    const seen = new Set<string>()
    for (const pair of pairs) {
      assert.notEqual(pair.player1Id, pair.player2Id)
      const key =
        pair.player1Id < pair.player2Id
          ? `${pair.player1Id}|${pair.player2Id}`
          : `${pair.player2Id}|${pair.player1Id}`
      assert.equal(seen.has(key), false, 'duplicate pairing found')
      seen.add(key)

      counts.set(pair.player1Id, (counts.get(pair.player1Id) ?? 0) + 1)
      counts.set(pair.player2Id, (counts.get(pair.player2Id) ?? 0) + 1)
    }

    for (const id of ids) {
      assert.equal(counts.get(id), k)
    }
  }
})
