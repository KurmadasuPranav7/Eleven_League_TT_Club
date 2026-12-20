import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeHeadToHead,
  computeLeaderboard,
  evaluateMatchGames,
  getFirstServerForGame,
  getServeState,
  validateGameScore,
} from '../src/lib/ttRules.ts'
import type { Match, Player } from '../src/types/club.ts'

const alice: Player = {
  id: 'p1',
  auth_user_id: null,
  name: 'Alice',
  expertise: 'Advanced',
  play_style: 'Shakehand',
  visit_frequency: 'Daily',
  bio: null,
  role: 'admin',
  created_at: '2026-11-01T10:00:00Z',
}

const bob: Player = {
  id: 'p2',
  auth_user_id: null,
  name: 'Bob',
  expertise: 'Intermediate',
  play_style: 'Penhold',
  visit_frequency: 'Weekends',
  bio: null,
  role: 'member',
  created_at: '2026-11-01T10:05:00Z',
}

test('validateGameScore enforces Always-11 and win-by-2 rules', () => {
  assert.equal(validateGameScore(11, 9).valid, true)
  assert.equal(validateGameScore(11, 2).winner, 1)
  assert.equal(validateGameScore(10, 12).winner, 2)
  assert.equal(validateGameScore(10, 9).valid, false)
  assert.equal(validateGameScore(11, 10).valid, false)
  assert.equal(validateGameScore(13, 10).valid, false)
})

test('evaluateMatchGames stops at clinching game and nullifies trailing games', () => {
  // Best of 5: Alice wins first 3 games; games 4 and 5 must be nullified
  const progress = evaluateMatchGames(
    [
      { player1_points: 11, player2_points: 7 },
      { player1_points: 11, player2_points: 9 },
      { player1_points: 12, player2_points: 10 },
      { player1_points: 11, player2_points: 0 },
      { player1_points: 11, player2_points: 0 },
    ],
    5,
  )

  assert.equal(progress.winnerSlot, 1)
  assert.equal(progress.clinchedAtIndex, 2)
  assert.equal(progress.playedGames.length, 3)
  assert.equal(progress.p1GamesWon, 3)
  assert.equal(progress.p2GamesWon, 0)
})

test('computeLeaderboard and computeHeadToHead aggregate career and opponent stats accurately', () => {
  const matches: Match[] = [
    {
      id: 'm1',
      player1_id: 'p1',
      player2_id: 'p2',
      referee_id: null,
      best_of: 3,
      winner_id: 'p1',
      played_at: '2026-11-10T18:00:00Z',
      notes: null,
      games: [
        { id: 'g1', match_id: 'm1', game_number: 1, player1_points: 9, player2_points: 11 },
        { id: 'g2', match_id: 'm1', game_number: 2, player1_points: 11, player2_points: 5 },
        { id: 'g3', match_id: 'm1', game_number: 3, player1_points: 11, player2_points: 2 },
      ],
    },
    {
      id: 'm2',
      player1_id: 'p1',
      player2_id: 'p2',
      referee_id: null,
      best_of: 1,
      winner_id: 'p2',
      played_at: '2026-11-12T18:00:00Z',
      notes: null,
      games: [
        { id: 'g4', match_id: 'm2', game_number: 1, player1_points: 8, player2_points: 11 },
      ],
    },
  ]

  const board = computeLeaderboard([alice, bob], matches)
  const aliceRow = board.find((r) => r.player.id === 'p1')
  const bobRow = board.find((r) => r.player.id === 'p2')

  assert.ok(aliceRow && bobRow)
  assert.equal(aliceRow.pointsScored, 39) // 9 + 11 + 11 + 8
  assert.equal(aliceRow.pointsLost, 29)   // 11 + 5 + 2 + 11
  assert.equal(aliceRow.threeGameWins, 1)
  assert.equal(aliceRow.oneGameWins, 0)

  assert.equal(bobRow.oneGameWins, 1)
  assert.equal(bobRow.pointsScored, 29)
  assert.equal(bobRow.pointsLost, 39)

  const aliceVsBob = computeHeadToHead('p1', [alice, bob], matches)[0]
  assert.equal(aliceVsBob.matchesPlayed, 2)
  assert.equal(aliceVsBob.wins, 1)
  assert.equal(aliceVsBob.losses, 1)
  assert.equal(aliceVsBob.winPercentage, 50)
  assert.equal(aliceVsBob.lossPercentage, 50)
  assert.equal(aliceVsBob.pointsWon, 39)
  assert.equal(aliceVsBob.pointsLost, 29)
  assert.equal(aliceVsBob.currentStreak, 'L1')
})

test('getFirstServerForGame alternates games cleanly', () => {
  assert.equal(getFirstServerForGame(0, 1), 1)
  assert.equal(getFirstServerForGame(1, 1), 2)
  assert.equal(getFirstServerForGame(2, 1), 1)
  assert.equal(getFirstServerForGame(3, 1), 2)

  assert.equal(getFirstServerForGame(0, 2), 2)
  assert.equal(getFirstServerForGame(1, 2), 1)
  assert.equal(getFirstServerForGame(2, 2), 2)
})

test('getServeState switches every 2 points normally and every 1 point at deuce', () => {
  // Normal 2-point rotation starting with Player 1
  assert.deepEqual(getServeState(0, 0, 1), {
    server: 1,
    isDeuce: false,
    serveNumber: 1,
    servesPerTurn: 2,
  })
  assert.deepEqual(getServeState(1, 0, 1), {
    server: 1,
    isDeuce: false,
    serveNumber: 2,
    servesPerTurn: 2,
  })
  assert.deepEqual(getServeState(1, 1, 1), {
    server: 2,
    isDeuce: false,
    serveNumber: 1,
    servesPerTurn: 2,
  })
  assert.deepEqual(getServeState(2, 1, 1), {
    server: 2,
    isDeuce: false,
    serveNumber: 2,
    servesPerTurn: 2,
  })
  assert.deepEqual(getServeState(3, 1, 1), {
    server: 1,
    isDeuce: false,
    serveNumber: 1,
    servesPerTurn: 2,
  })

  // Just before deuce (10-9 = 19 total points -> Player 2 serving 2nd serve)
  assert.deepEqual(getServeState(10, 9, 1), {
    server: 2,
    isDeuce: false,
    serveNumber: 2,
    servesPerTurn: 2,
  })

  // Deuce (10-10+ switches every 1 point)
  assert.deepEqual(getServeState(10, 10, 1), {
    server: 1,
    isDeuce: true,
    serveNumber: 1,
    servesPerTurn: 1,
  })
  assert.deepEqual(getServeState(11, 10, 1), {
    server: 2,
    isDeuce: true,
    serveNumber: 1,
    servesPerTurn: 1,
  })
  assert.deepEqual(getServeState(11, 11, 1), {
    server: 1,
    isDeuce: true,
    serveNumber: 1,
    servesPerTurn: 1,
  })
  assert.deepEqual(getServeState(12, 11, 1), {
    server: 2,
    isDeuce: true,
    serveNumber: 1,
    servesPerTurn: 1,
  })

  // Starting with Player 2 at deuce
  assert.equal(getServeState(10, 10, 2).server, 2)
  assert.equal(getServeState(10, 11, 2).server, 1)
})
