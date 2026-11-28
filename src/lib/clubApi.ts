import { supabase } from './supabase'
import type {
  ExpertiseLevel,
  Match,
  MatchGame,
  MatchGameInput,
  Player,
  PlayerContact,
  PlayerRole,
  PlayStyle,
  VisitFrequency,
} from '../types/club'

// Keep these as single string literals: Supabase's types read the column list from the
// literal itself, so joining strings with + would turn the result into an error type.
const PLAYER_COLUMNS = 'id, auth_user_id, name, expertise, play_style, visit_frequency, bio, role, created_at, elo, rd, matches_played, matches_won, points_won, points_lost, last_played_at' as const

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