import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { AuthContext, type SignUpInput } from './useAuth'
import { normalizePhoneDigits, phoneToAuthEmail, supabase } from '../lib/supabase'
import type { Player } from '../types/club'

async function fetchPlayerForAuthUser(authUserId: string): Promise<Player | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('players')
    .select('id, auth_user_id, name, expertise, play_style, visit_frequency, bio, role, created_at')
    .eq('auth_user_id', authUserId)
    .maybeSingle()

  if (error) {
    console.error('Failed to load signed-in player profile:', error.message)
    return null
  }
  return (data as Player | null) ?? null
}

/**
 * Provides Supabase Auth session state and the matching club player profile.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [currentPlayer, setCurrentPlayer] = useState<Player | null>(null)
  const [loading, setLoading] = useState(() => Boolean(supabase))

  const syncSession = useCallback(async (authUser: User | null) => {
    setUser(authUser)
    if (!authUser) {
      setCurrentPlayer(null)
      setLoading(false)
      return
    }
    const player = await fetchPlayerForAuthUser(authUser.id)
    setCurrentPlayer(player)
    setLoading(false)
  }, [])

  useEffect(() => {
    if (!supabase) return

    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      void syncSession(data.session?.user ?? null)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return
      void syncSession(session?.user ?? null)
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [syncSession])

  const refreshCurrentPlayer = useCallback(async () => {
    if (!user) {
      setCurrentPlayer(null)
      return
    }
    const player = await fetchPlayerForAuthUser(user.id)
    setCurrentPlayer(player)
  }, [user])

  const signUp = useCallback(async (input: SignUpInput): Promise<Player> => {
    if (!supabase) {
      throw new Error('Supabase is not configured.')
    }
    const digits = normalizePhoneDigits(input.phone)
    if (digits.length < 7) {
      throw new Error('Enter a valid telephone number (at least 7 digits).')
    }
    if (input.passcode.length < 6) {
      throw new Error('Passcode must be at least 6 characters.')
    }

    const email = phoneToAuthEmail(input.phone)
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password: input.passcode,
    })

    if (authError) {
      if (authError.message.toLowerCase().includes('already registered')) {
        throw new Error('This telephone number is already registered. Please sign in instead.')
      }
      throw new Error(authError.message)
    }

    const authUser = authData.user
    if (!authUser || !authData.session) {
      throw new Error(
        'Account created, but email confirmation is enabled in Supabase. Turn OFF "Confirm email" in Supabase Authentication -> Providers -> Email.',
      )
    }

    const { data: playerRow, error: playerError } = await supabase
      .from('players')
      .insert({
        auth_user_id: authUser.id,
        name: input.name.trim(),
        expertise: input.expertise,
        play_style: input.playStyle,
        visit_frequency: input.visitFrequency,
      })
      .select('id, auth_user_id, name, expertise, play_style, visit_frequency, bio, role, created_at')
      .single()

    if (playerError) throw new Error(playerError.message)

    const createdPlayer = playerRow as Player
    const { error: contactError } = await supabase.from('player_contacts').insert({
      player_id: createdPlayer.id,
      phone: input.phone.trim(),
    })

    if (contactError) throw new Error(contactError.message)

    setUser(authUser)
    setCurrentPlayer(createdPlayer)
    return createdPlayer
  }, [])

  const signIn = useCallback(async (phone: string, passcode: string) => {
    if (!supabase) {
      throw new Error('Supabase is not configured.')
    }
    const digits = normalizePhoneDigits(phone)
    if (digits.length < 7) {
      throw new Error('Enter the telephone number you registered with.')
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: phoneToAuthEmail(phone),
      password: passcode,
    })

    if (error) {
      throw new Error('Invalid telephone number or passcode.')
    }

    await syncSession(data.user)
  }, [syncSession])

  const signOut = useCallback(async () => {
    if (!supabase) return
    await supabase.auth.signOut()
    setUser(null)
    setCurrentPlayer(null)
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        currentPlayer,
        loading,
        signUp,
        signIn,
        signOut,
        refreshCurrentPlayer,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
