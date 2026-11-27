import { createContext, useContext } from 'react'
import type { User } from '@supabase/supabase-js'
import type { ExpertiseLevel, Player, PlayStyle, VisitFrequency } from '../types/club'

export interface SignUpInput {
  name: string
  phone: string
  passcode: string
  expertise: ExpertiseLevel
  playStyle: PlayStyle | null
  visitFrequency: VisitFrequency | null
}

export interface AuthContextValue {
  user: User | null
  currentPlayer: Player | null
  loading: boolean
  signUp: (input: SignUpInput) => Promise<Player>
  signIn: (phone: string, passcode: string) => Promise<void>
  signOut: () => Promise<void>
  refreshCurrentPlayer: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.')
  }
  return ctx
}
