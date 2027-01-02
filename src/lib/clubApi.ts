import { supabase } from './supabase'
import type {
  ClubSession,
  ClubSessionMatch,
  ExpertiseLevel,
  Match,
  MatchGame,
  MatchGameInput,
  Player,
  PlayerContact,
  PlayerRole,
  PlayStyle,
  SessionKind,
  SessionStatus,
  VisitFrequency,
} from '../types/club'
import {
  generateFixedMatchPairs,
  generateRoundRobinPairs,
  getNextKnockoutSlots,
  orderMatchesForFairRest,
} from './scheduler'

// Keep these as single string literals: Supabase's types read the column list from the
// literal itself, so joining strings with + would turn the result into an error type.
const PLAYER_COLUMNS = 'id, auth_user_id, name, expertise, play_style, visit_frequency, bio, role, created_at, elo, rd, matches_played, matches_won, points_won, points_lost, last_played_at' as const
const SESSION_COLUMNS = 'id, kind, name, status, best_of, matches_per_player, cycle_number, player_ids, has_knockouts, knockout_best_of, created_by, created_at, expires_at' as const
const SESSION_MATCH_COLUMNS = 'id, session_id, cycle_number, match_order, player1_id, player2_id, match_id, status, stage, completed_at' as const

function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
  }
  return supabase
}

export async function fetchPlayers(): Promise<Player[]> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('players')
    .select(PLAYER_COLUMNS)
    .order('name', { ascending: true })

  if (error) throw new Error(error.message)
  return (data ?? []) as Player[]
}

export async function fetchMatches(): Promise<Match[]> {
  const client = requireSupabase()
  const { data: matchRows, error: matchError } = await client
    .from('matches')
    .select('id, player1_id, player2_id, referee_id, best_of, winner_id, played_at, notes, player1_elo_before, player1_elo_after, player2_elo_before, player2_elo_after')
    .order('played_at', { ascending: false })

  if (matchError) throw new Error(matchError.message)
  if (!matchRows || matchRows.length === 0) return []

  const { data: gameRows, error: gameError } = await client
    .from('match_games')
    .select('id, match_id, game_number, player1_points, player2_points')
    .order('game_number', { ascending: true })

  if (gameError) throw new Error(gameError.message)

  const gamesByMatch = new Map<string, MatchGame[]>()
  for (const game of (gameRows ?? []) as MatchGame[]) {
    const list = gamesByMatch.get(game.match_id) ?? []
    list.push(game)
    gamesByMatch.set(game.match_id, list)
  }

  return matchRows.map((row) => ({
    ...row,
    games: gamesByMatch.get(row.id) ?? [],
  })) as Match[]
}

export interface RecordMatchPayload {
  player1Id: string
  player2Id: string
  refereeId: string | null
  bestOf: number
  games: MatchGameInput[]
  notes?: string
}

export async function recordMatch(payload: RecordMatchPayload): Promise<string> {
  const client = requireSupabase()
  const { data, error } = await client.rpc('record_match', {
    p_player1_id: payload.player1Id,
    p_player2_id: payload.player2Id,
    p_referee_id: payload.refereeId,
    p_best_of: payload.bestOf,
    p_games: payload.games,
    p_notes: payload.notes?.trim() || null,
  })

  if (error) throw new Error(error.message)
  return data as string
}

export interface UpdateProfilePayload {
  playerId: string
  name: string
  expertise: ExpertiseLevel
  playStyle: PlayStyle | null
  visitFrequency: VisitFrequency | null
  bio: string | null
}

export async function updateOwnProfile(payload: UpdateProfilePayload): Promise<Player> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('players')
    .update({
      name: payload.name.trim(),
      expertise: payload.expertise,
      play_style: payload.playStyle,
      visit_frequency: payload.visitFrequency,
      bio: payload.bio?.trim() || null,
    })
    .eq('id', payload.playerId)
    .select(PLAYER_COLUMNS)
    .single()

  if (error) throw new Error(error.message)
  return data as Player
}

export async function fetchAdminContacts(): Promise<Map<string, string>> {
  const client = requireSupabase()
  const { data, error } = await client
    .from('player_contacts')
    .select('player_id, phone')

  if (error) throw new Error(error.message)
  const map = new Map<string, string>()
  for (const row of (data ?? []) as PlayerContact[]) {
    map.set(row.player_id, row.phone)
  }
  return map
}

export async function updatePlayerRole(playerId: string, role: PlayerRole): Promise<void> {
  const client = requireSupabase()
  const { error } = await client
    .from('players')
    .update({ role })
    .eq('id', playerId)

  if (error) throw new Error(error.message)
}

export async function deleteMatch(matchId: string): Promise<void> {
  const client = requireSupabase()
  const { error } = await client.from('matches').delete().eq('id', matchId)
  if (error) throw new Error(error.message)
}

// =============================================================================
// Play Sessions (Casual Cycles & Tournaments)
// =============================================================================

export async function cleanupExpiredCasualSessions(): Promise<void> {
  const client = requireSupabase()
  await client.rpc('cleanup_expired_casual_sessions')
}

export async function fetchClubSessions(): Promise<ClubSession[]> {
  const client = requireSupabase()
  const nowIso = new Date().toISOString()
  const { data, error } = await client
    .from('club_sessions')
    .select(SESSION_COLUMNS)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .order('created_at', { ascending: false })

  if (error) throw new Error(error.message)
  return (data ?? []) as ClubSession[]
}

export async function fetchTournamentSessionMatches(
  sessionIds: string[],
): Promise<ClubSessionMatch[]> {
  if (sessionIds.length === 0) return []
  const client = requireSupabase()
  const { data, error } = await client
    .from('club_session_matches')
    .select(SESSION_MATCH_COLUMNS)
    .in('session_id', sessionIds)

  if (error) throw new Error(error.message)
  return (data ?? []) as ClubSessionMatch[]
}

export async function fetchClubSessionDetail(
  sessionId: string,
): Promise<{ session: ClubSession | null; slots: ClubSessionMatch[] }> {
  const client = requireSupabase()
  const nowIso = new Date().toISOString()

  const { data: sessionData, error: sessionError } = await client
    .from('club_sessions')
    .select(SESSION_COLUMNS)
    .eq('id', sessionId)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .maybeSingle()

  if (sessionError) throw new Error(sessionError.message)
  if (!sessionData) return { session: null, slots: [] }

  const { data: slotRows, error: slotError } = await client
    .from('club_session_matches')
    .select(SESSION_MATCH_COLUMNS)
    .eq('session_id', sessionId)
    .order('cycle_number', { ascending: true })
    .order('match_order', { ascending: true })

  if (slotError) throw new Error(slotError.message)
  return {
    session: sessionData as ClubSession,
    slots: (slotRows ?? []) as ClubSessionMatch[],
  }
}

export interface CreateClubSessionPayload {
  kind: SessionKind
  name: string
  bestOf: number
  playerIds: string[]
  matchesPerPlayer?: number | null
  hasKnockouts?: boolean
  knockoutBestOf?: number | null
  createdBy: string | null
}

export async function createClubSession(
  payload: CreateClubSessionPayload,
): Promise<ClubSession> {
  const client = requireSupabase()
  // Best-effort cleanup of expired 24h casual cycles.
  await cleanupExpiredCasualSessions()

  const expiresAt =
    payload.kind === 'casual'
      ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      : null

  const rawPairs =
    payload.kind === 'fixed_matches'
      ? generateFixedMatchPairs(payload.playerIds, payload.matchesPerPlayer ?? 2)
      : generateRoundRobinPairs(payload.playerIds, 1)

  const orderedPairs = orderMatchesForFairRest(rawPairs)

  const hasKnockouts =
    payload.kind !== 'casual' && Boolean(payload.hasKnockouts) && payload.playerIds.length >= 4

  const { data: created, error: createError } = await client
    .from('club_sessions')
    .insert({
      kind: payload.kind,
      name: payload.name.trim(),
      status: 'active',
      best_of: payload.bestOf,
      matches_per_player: payload.kind === 'fixed_matches' ? payload.matchesPerPlayer ?? 2 : null,
      cycle_number: 1,
      player_ids: payload.playerIds,
      has_knockouts: hasKnockouts,
      knockout_best_of: hasKnockouts ? payload.knockoutBestOf ?? null : null,
      created_by: payload.createdBy,
      expires_at: expiresAt,
    })
    .select(SESSION_COLUMNS)
    .single()

  if (createError) throw new Error(createError.message)
  const session = created as ClubSession

  const slotRows = orderedPairs.map((pair, idx) => ({
    session_id: session.id,
    cycle_number: 1,
    match_order: idx + 1,
    player1_id: pair.player1Id,
    player2_id: pair.player2Id,
    status: 'pending',
    stage: 'group',
  }))

  const { error: slotsError } = await client.from('club_session_matches').insert(slotRows)
  if (slotsError) throw new Error(slotsError.message)

  return session
}

export async function repeatCasualCycle(
  session: ClubSession,
  existingSlots: ClubSessionMatch[],
): Promise<ClubSessionMatch[]> {
  const client = requireSupabase()
  const nextCycle = session.cycle_number + 1
  const lastSlot = existingSlots[existingSlots.length - 1]
  const recentPlayers = lastSlot ? [lastSlot.player1_id, lastSlot.player2_id] : []

  const rawPairs = generateRoundRobinPairs(session.player_ids, nextCycle)
  const orderedPairs = orderMatchesForFairRest(rawPairs, recentPlayers)

  const newRows = orderedPairs.map((pair, idx) => ({
    session_id: session.id,
    cycle_number: nextCycle,
    match_order: idx + 1,
    player1_id: pair.player1Id,
    player2_id: pair.player2Id,
    status: 'pending',
  }))

  const { data: inserted, error: insertError } = await client
    .from('club_session_matches')
    .insert(newRows)
    .select(SESSION_MATCH_COLUMNS)

  if (insertError) throw new Error(insertError.message)

  const { error: updateError } = await client
    .from('club_sessions')
    .update({ cycle_number: nextCycle, status: 'active' })
    .eq('id', session.id)

  if (updateError) throw new Error(updateError.message)
  return (inserted ?? []) as ClubSessionMatch[]
}

export async function completeSessionMatchSlot(
  slotId: string,
  matchId: string,
  sessionId?: string | null,
): Promise<void> {
  const client = requireSupabase()
  const { error } = await client
    .from('club_session_matches')
    .update({
      status: 'completed',
      match_id: matchId,
      completed_at: new Date().toISOString(),
    })
    .eq('id', slotId)

  if (error) throw new Error(error.message)

  if (sessionId) {
    await advanceTournamentKnockouts(sessionId)
  }
}

/**
 * Checks whether a knockout tournament has just finished its group stage or semi-finals
 * and auto-generates the next round (SF1/SF2 or Final) if ready.
 * Safe to call repeatedly thanks to the unique partial index on knockout slots.
 */
export async function advanceTournamentKnockouts(
  sessionId: string,
): Promise<ClubSessionMatch[]> {
  const client = requireSupabase()
  const [{ session, slots }, players, matches] = await Promise.all([
    fetchClubSessionDetail(sessionId),
    fetchPlayers(),
    fetchMatches(),
  ])
  if (!session || session.kind === 'casual' || !session.has_knockouts) return []

  const matchesById = new Map(matches.map((m) => [m.id, m]))
  const toCreate = getNextKnockoutSlots(session, players, slots, matchesById)
  if (toCreate.length === 0) return []

  const maxCycle = slots.reduce((max, s) => Math.max(max, s.cycle_number), 1)
  const rows = toCreate.map((item) => ({
    session_id: session.id,
    cycle_number: maxCycle,
    match_order: item.match_order,
    player1_id: item.player1_id,
    player2_id: item.player2_id,
    status: 'pending',
    stage: item.stage,
  }))

  const { data, error } = await client
    .from('club_session_matches')
    .insert(rows)
    .select(SESSION_MATCH_COLUMNS)

  if (error) {
    // Ignore duplicate key error (23505) if another player concurrently triggered advancement.
    if (error.code === '23505') return []
    throw new Error(error.message)
  }

  return (data ?? []) as ClubSessionMatch[]
}

export async function setSessionMatchSlotStatus(
  slotId: string,
  status: 'pending' | 'skipped',
): Promise<void> {
  const client = requireSupabase()
  const { error } = await client
    .from('club_session_matches')
    .update({ status })
    .eq('id', slotId)

  if (error) throw new Error(error.message)
}

export async function updateClubSessionStatus(
  sessionId: string,
  status: SessionStatus,
): Promise<void> {
  const client = requireSupabase()
  const { error } = await client
    .from('club_sessions')
    .update({ status })
    .eq('id', sessionId)

  if (error) throw new Error(error.message)
}

export async function deleteClubSession(sessionId: string): Promise<void> {
  const client = requireSupabase()
  const { error } = await client.from('club_sessions').delete().eq('id', sessionId)
  if (error) throw new Error(error.message)
}