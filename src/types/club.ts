export type ExpertiseLevel = 'Beginner' | 'Intermediate' | 'Advanced' | 'Club Pro'
export type PlayStyle = 'Shakehand' | 'Penhold' | 'Other'
export type VisitFrequency = 'Daily' | 'Weekly' | 'Weekends'
export type PlayerRole = 'member' | 'admin'

export interface Player {
  id: string
  auth_user_id: string | null
  name: string
  expertise: ExpertiseLevel
  play_style: PlayStyle | null
  visit_frequency: VisitFrequency | null
  bio: string | null
  role: PlayerRole
  created_at: string
  elo: number
  rd: number
  matches_played: number
  matches_won: number
  points_won: number
  points_lost: number
  last_played_at: string | null
}

export interface PlayerContact {
  player_id: string
  phone: string
}

export interface MatchGameInput {
  player1_points: number
  player2_points: number
}

export interface MatchGame extends MatchGameInput {
  id: string
  match_id: string
  game_number: number
}

export interface Match {
  id: string
  player1_id: string
  player2_id: string
  referee_id: string | null
  best_of: number
  winner_id: string
  played_at: string
  notes: string | null
  player1_elo_before: number | null
  player1_elo_after: number | null
  player2_elo_before: number | null
  player2_elo_after: number | null
  games: MatchGame[]
}

export interface PlayerCareerStats {
  player: Player
  matchesPlayed: number
  matchesWon: number
  matchesLost: number
  winRate: number
  pointsScored: number
  pointsLost: number
  pointDiff: number
  gamesWon: number
  gamesLost: number
  oneGameWins: number
  threeGameWins: number
  fiveGameWins: number
  otherFormatWins: number
}

export interface HeadToHeadStats {
  opponent: Player
  matchesPlayed: number
  wins: number
  losses: number
  winPercentage: number
  lossPercentage: number
  pointsWon: number
  pointsLost: number
  pointDiff: number
  gamesWon: number
  gamesLost: number
  oneGameWins: number
  threeGameWins: number
  fiveGameWins: number
  currentStreak: string
  lastPlayedAt: string | null
}

export type SessionKind = 'casual' | 'round_robin' | 'fixed_matches'
export type SessionStatus = 'active' | 'completed'
export type SessionMatchStatus = 'pending' | 'completed' | 'skipped'
export type SessionMatchStage = 'group' | 'semi_final' | 'final'

export interface ClubSession {
  id: string
  kind: SessionKind
  name: string
  status: SessionStatus
  best_of: number
  matches_per_player: number | null
  cycle_number: number
  player_ids: string[]
  has_knockouts: boolean
  knockout_best_of: number | null
  created_by: string | null
  created_at: string
  expires_at: string | null
}

export interface ClubSessionMatch {
  id: string
  session_id: string
  cycle_number: number
  match_order: number
  player1_id: string
  player2_id: string
  match_id: string | null
  status: SessionMatchStatus
  stage: SessionMatchStage
  completed_at: string | null
}

export interface TournamentStanding {
  player: Player
  played: number
  wins: number
  losses: number
  gamesWon: number
  gamesLost: number
  pointsWon: number
  pointsLost: number
  pointDiff: number
}