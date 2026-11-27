import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

export const isSupabaseConfigured =
  supabaseUrl.length > 0 &&
  supabaseAnonKey.length > 0 &&
  !supabaseUrl.includes('your-project-id')

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null

/**
 * Converts a user-entered telephone string into a deterministic synthetic email
 * for Supabase email+password authentication without requiring email or SMS OTP.
 */
export function phoneToAuthEmail(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  return `p${digits}@elevenpoint.local`
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '')
}
