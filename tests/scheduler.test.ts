import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeTournamentStandings,
  computeTournamentWins,
  generateFixedMatchPairs,
  generateRoundRobinPairs,
  getNextKnockoutSlots,
  getSlotBestOf,
  orderMatchesForFairRest,
  validateFixedMatchesDraw,
} from '../src/lib/scheduler.ts'
import type { ClubSession, ClubSessionMatch, Match, Player } from '../src/types/club.ts'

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

function makePlayer(id: string, name: string): Player {
  return {
    id,
    auth_user_id: null,
    name,
    expertise: 'Intermediate',
    play_style: null,
    visit_frequency: null,
    bio: null,
    role: 'member',
    created_at: '2026-11-01T00:00:00Z',
    elo: 1200,
    rd: 200,
    matches_played: 0,
    matches_won: 0,
    points_won: 0,
    points_lost: 0,
    last_played_at: null,
  }
}

function makeMatch(id: string, p1: string, p2: string, winner: string): Match {
  const p1Won = winner === p1
  return {
    id,
    player1_id: p1,
    player2_id: p2,
    referee_id: null,
    best_of: 1,
    winner_id: winner,
    played_at: '2026-12-01T10:00:00Z',
    notes: null,
    player1_elo_before: 1200,
    player1_elo_after: p1Won ? 1210 : 1190,
    player2_elo_before: 1200,
    player2_elo_after: p1Won ? 1190 : 1210,
    games: [
      {
        id: `g-${id}`,
        match_id: id,
        game_number: 1,
        player1_points: p1Won ? 11 : 7,
        player2_points: p1Won ? 7 : 11,
      },
    ],
  }
}

test('4-player knockout tournament skips semi-finals and generates Final (#1 vs #2)', () => {
  const players = [
    makePlayer('p1', 'Alice'),
    makePlayer('p2', 'Bob'),
    makePlayer('p3', 'Carol'),
    makePlayer('p4', 'Dave'),
  ]
  const pairs = generateRoundRobinPairs(['p1', 'p2', 'p3', 'p4'], 1)
  const matchesById = new Map<string, Match>()
  // Give p1=3 wins, p2=2 wins, p3=1 win, p4=0 wins
  const rank = new Map([['p1', 1], ['p2', 2], ['p3', 3], ['p4', 4]])

  const slots: ClubSessionMatch[] = pairs.map((pair, idx) => {
    const winner =
      (rank.get(pair.player1Id) ?? 9) < (rank.get(pair.player2Id) ?? 9)
        ? pair.player1Id
        : pair.player2Id
    const matchId = `m${idx}`
    matchesById.set(matchId, makeMatch(matchId, pair.player1Id, pair.player2Id, winner))
    return {
      id: `s${idx}`,
      session_id: 'sess-4',
      cycle_number: 1,
      match_order: idx + 1,
      player1_id: pair.player1Id,
      player2_id: pair.player2Id,
      match_id: matchId,
      status: 'completed',
      stage: 'group',
      completed_at: '2026-12-01T10:00:00Z',
    }
  })

  const next = getNextKnockoutSlots(
    { kind: 'round_robin', has_knockouts: true, player_ids: ['p1', 'p2', 'p3', 'p4'] },
    players,
    slots,
    matchesById,
  )

  assert.equal(next.length, 1)
  assert.equal(next[0].stage, 'final')
  assert.equal(next[0].player1_id, 'p1')
  assert.equal(next[0].player2_id, 'p2')
})

test('5-player knockout tournament generates SF1 (#1 vs #4), SF2 (#2 vs #3), then Final', () => {
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5']
  const players = ids.map((id, i) => makePlayer(id, `Player ${i + 1}`))
  const rank = new Map(ids.map((id, i) => [id, i + 1]))
  const pairs = generateRoundRobinPairs(ids, 1)
  const matchesById = new Map<string, Match>()

  const groupSlots: ClubSessionMatch[] = pairs.map((pair, idx) => {
    const winner =
      (rank.get(pair.player1Id) ?? 9) < (rank.get(pair.player2Id) ?? 9)
        ? pair.player1Id
        : pair.player2Id
    const matchId = `m${idx}`
    matchesById.set(matchId, makeMatch(matchId, pair.player1Id, pair.player2Id, winner))
    return {
      id: `s${idx}`,
      session_id: 'sess-5',
      cycle_number: 1,
      match_order: idx + 1,
      player1_id: pair.player1Id,
      player2_id: pair.player2Id,
      match_id: matchId,
      status: 'completed',
      stage: 'group',
      completed_at: '2026-12-01T10:00:00Z',
    }
  })

  const sessionMeta = { kind: 'round_robin' as const, has_knockouts: true, player_ids: ids }
  const semis = getNextKnockoutSlots(sessionMeta, players, groupSlots, matchesById)
  assert.equal(semis.length, 2)
  assert.deepEqual(
    semis.map((s) => [s.stage, s.match_order, s.player1_id, s.player2_id]),
    [
      ['semi_final', 1, 'p1', 'p4'],
      ['semi_final', 2, 'p2', 'p3'],
    ],
  )

  // Complete SF1 (p1 wins) and SF2 (p3 upsets p2)
  matchesById.set('msf1', makeMatch('msf1', 'p1', 'p4', 'p1'))
  matchesById.set('msf2', makeMatch('msf2', 'p2', 'p3', 'p3'))
  const allSlots: ClubSessionMatch[] = [
    ...groupSlots,
    {
      id: 'sf1',
      session_id: 'sess-5',
      cycle_number: 1,
      match_order: 1,
      player1_id: 'p1',
      player2_id: 'p4',
      match_id: 'msf1',
      status: 'completed',
      stage: 'semi_final',
      completed_at: '2026-12-01T11:00:00Z',
    },
    {
      id: 'sf2',
      session_id: 'sess-5',
      cycle_number: 1,
      match_order: 2,
      player1_id: 'p2',
      player2_id: 'p3',
      match_id: 'msf2',
      status: 'completed',
      stage: 'semi_final',
      completed_at: '2026-12-01T11:15:00Z',
    },
  ]

  // Group standings should ignore semi-final matches
  const standings = computeTournamentStandings(ids, players, allSlots, matchesById)
  assert.equal(standings.find((s) => s.player.id === 'p1')?.wins, 4)

  const finals = getNextKnockoutSlots(sessionMeta, players, allSlots, matchesById)
  assert.equal(finals.length, 1)
  assert.equal(finals[0].stage, 'final')
  assert.equal(finals[0].player1_id, 'p1')
  assert.equal(finals[0].player2_id, 'p3')

  // Knockout best-of override helper
  assert.equal(getSlotBestOf({ best_of: 3, knockout_best_of: 5 }, { stage: 'group' }), 3)
  assert.equal(getSlotBestOf({ best_of: 3, knockout_best_of: 5 }, { stage: 'semi_final' }), 5)
  assert.equal(getSlotBestOf({ best_of: 3, knockout_best_of: null }, { stage: 'final' }), 3)
})

test('computeTournamentWins counts knockout finals and finished round-robins, ignoring casual and active events', () => {
  const players = [
    makePlayer('p1', 'Alice'),
    makePlayer('p2', 'Bob'),
    makePlayer('p3', 'Carol'),
    makePlayer('p4', 'Dave'),
  ]
  const matchesById = new Map<string, Match>([
    ['m-final', makeMatch('m-final', 'p1', 'p2', 'p2')],
    ['m-rr1', makeMatch('m-rr1', 'p1', 'p2', 'p1')],
    ['m-rr2', makeMatch('m-rr2', 'p1', 'p3', 'p1')],
    ['m-cas', makeMatch('m-cas', 'p3', 'p4', 'p3')],
  ])
  const sessions: ClubSession[] = [
    {
      id: 't-ko',
      kind: 'round_robin',
      name: 'Knockout Open',
      status: 'active',
      best_of: 3,
      matches_per_player: null,
      cycle_number: 1,
      player_ids: ['p1', 'p2', 'p3', 'p4'],
      has_knockouts: true,
      knockout_best_of: 5,
      created_by: null,
      created_at: '2026-12-01T00:00:00Z',
      expires_at: null,
    },
    {
      id: 't-rr',
      kind: 'round_robin',
      name: 'League Night',
      status: 'completed',
      best_of: 3,
      matches_per_player: null,
      cycle_number: 1,
      player_ids: ['p1', 'p2', 'p3'],
      has_knockouts: false,
      knockout_best_of: null,
      created_by: null,
      created_at: '2026-12-02T00:00:00Z',
      expires_at: null,
    },
    {
      id: 't-open',
      kind: 'fixed_matches',
      name: 'Ongoing',
      status: 'active',
      best_of: 3,
      matches_per_player: 2,
      cycle_number: 1,
      player_ids: ['p1', 'p2', 'p3'],
      has_knockouts: false,
      knockout_best_of: null,
      created_by: null,
      created_at: '2026-12-03T00:00:00Z',
      expires_at: null,
    },
    {
      id: 'c-1',
      kind: 'casual',
      name: 'Casual',
      status: 'completed',
      best_of: 1,
      matches_per_player: null,
      cycle_number: 1,
      player_ids: ['p3', 'p4'],
      has_knockouts: false,
      knockout_best_of: null,
      created_by: null,
      created_at: '2026-12-04T00:00:00Z',
      expires_at: '2026-12-05T00:00:00Z',
    },
  ]
  const slots: ClubSessionMatch[] = [
    {
      id: 's-final',
      session_id: 't-ko',
      cycle_number: 1,
      match_order: 1,
      player1_id: 'p1',
      player2_id: 'p2',
      match_id: 'm-final',
      status: 'completed',
      stage: 'final',
      completed_at: '2026-12-01T12:00:00Z',
    },
    {
      id: 's-rr1',
      session_id: 't-rr',
      cycle_number: 1,
      match_order: 1,
      player1_id: 'p1',
      player2_id: 'p2',
      match_id: 'm-rr1',
      status: 'completed',
      stage: 'group',
      completed_at: '2026-12-02T12:00:00Z',
    },
    {
      id: 's-rr2',
      session_id: 't-rr',
      cycle_number: 1,
      match_order: 2,
      player1_id: 'p1',
      player2_id: 'p3',
      match_id: 'm-rr2',
      status: 'completed',
      stage: 'group',
      completed_at: '2026-12-02T12:15:00Z',
    },
    {
      id: 's-open-1',
      session_id: 't-open',
      cycle_number: 1,
      match_order: 1,
      player1_id: 'p1',
      player2_id: 'p2',
      match_id: 'm-rr1',
      status: 'completed',
      stage: 'group',
      completed_at: '2026-12-03T12:00:00Z',
    },
    {
      id: 's-open-2',
      session_id: 't-open',
      cycle_number: 1,
      match_order: 2,
      player1_id: 'p2',
      player2_id: 'p3',
      match_id: null,
      status: 'pending',
      stage: 'group',
      completed_at: null,
    },
    {
      id: 's-cas',
      session_id: 'c-1',
      cycle_number: 1,
      match_order: 1,
      player1_id: 'p3',
      player2_id: 'p4',
      match_id: 'm-cas',
      status: 'completed',
      stage: 'group',
      completed_at: '2026-12-04T12:00:00Z',
    },
  ]

  const wins = computeTournamentWins(sessions, slots, players, matchesById)
  assert.equal(wins.get('p1'), 1)
  assert.equal(wins.get('p2'), 1)
  assert.equal(wins.get('p3') ?? 0, 0)
  assert.equal(wins.get('p4') ?? 0, 0)
})
