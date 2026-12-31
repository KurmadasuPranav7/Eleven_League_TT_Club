-- =============================================================================
-- Eleven Point League: Play Sessions & Tournaments Schema
-- Run this once in the Supabase SQL Editor after schema.sql and elo_sql.sql.
-- =============================================================================

create table if not exists public.club_sessions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('casual', 'round_robin', 'fixed_matches')),
  name text not null,
  status text not null default 'active' check (status in ('active', 'completed')),
  best_of integer not null default 3 check (best_of >= 1 and best_of % 2 = 1),
  matches_per_player integer check (matches_per_player is null or matches_per_player >= 1),
  cycle_number integer not null default 1 check (cycle_number >= 1),
  player_ids uuid[] not null check (cardinality(player_ids) >= 2),
  created_by uuid references public.players(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  has_knockouts boolean not null default false,
  knockout_best_of integer check (knockout_best_of is null or (knockout_best_of >= 1 and knockout_best_of % 2 = 1))
);

-- Migration helpers for existing databases (safe to re-run):
alter table public.club_sessions
  add column if not exists has_knockouts boolean not null default false;

alter table public.club_sessions
  add column if not exists knockout_best_of integer
  check (knockout_best_of is null or (knockout_best_of >= 1 and knockout_best_of % 2 = 1));

-- Casual cycles always expire after 24 hours; tournaments stay permanently.
alter table public.club_sessions
  drop constraint if exists club_sessions_expiry_matches_kind;

alter table public.club_sessions
  add constraint club_sessions_expiry_matches_kind check (
    (kind = 'casual' and expires_at is not null) or
    (kind in ('round_robin', 'fixed_matches') and expires_at is null)
  );

create index if not exists idx_club_sessions_active_expiry
  on public.club_sessions(status, expires_at);

create table if not exists public.club_session_matches (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.club_sessions(id) on delete cascade,
  cycle_number integer not null default 1 check (cycle_number >= 1),
  match_order integer not null check (match_order >= 1),
  player1_id uuid not null references public.players(id) on delete cascade,
  player2_id uuid not null references public.players(id) on delete cascade,
  match_id uuid references public.matches(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'skipped')),
  stage text not null default 'group' check (stage in ('group', 'semi_final', 'final')),
  completed_at timestamptz,
  constraint club_session_matches_distinct_players check (player1_id <> player2_id)
);

-- Migration helper for existing databases (safe to re-run):
alter table public.club_session_matches
  add column if not exists stage text not null default 'group'
  check (stage in ('group', 'semi_final', 'final'));

create index if not exists idx_club_session_matches_session_order
  on public.club_session_matches(session_id, cycle_number, match_order);

-- Prevent duplicate knockout slots if two players finish matches at the same time.
create unique index if not exists idx_club_session_matches_knockout_unique
  on public.club_session_matches(session_id, stage, match_order)
  where stage in ('semi_final', 'final');

-- Helper function to delete expired casual cycles (and their slots via CASCADE).
create or replace function public.cleanup_expired_casual_sessions()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer := 0;
begin
  delete from public.club_sessions
  where kind = 'casual'
    and expires_at is not null
    and expires_at <= now();

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

grant execute on function public.cleanup_expired_casual_sessions() to anon, authenticated;

-- Optional background cleanup if pg_cron is enabled in your Supabase project:
-- select cron.schedule(
--   'cleanup-expired-casual-sessions',
--   '0 * * * *',
--   $$select public.cleanup_expired_casual_sessions();$$
-- );

-- =============================================================================
-- Row Level Security (RLS)
-- =============================================================================

alter table public.club_sessions enable row level security;
alter table public.club_session_matches enable row level security;

-- Read non-expired casual cycles and all tournaments.
drop policy if exists "Public read active club sessions" on public.club_sessions;
create policy "Public read active club sessions"
on public.club_sessions for select
to anon, authenticated
using (expires_at is null or expires_at > now());

-- Anyone can create a casual cycle; only admins can create tournaments.
drop policy if exists "Create casual sessions or admin tournaments" on public.club_sessions;
create policy "Create casual sessions or admin tournaments"
on public.club_sessions for insert
to anon, authenticated
with check (
  (kind = 'casual' and expires_at is not null)
  or (kind in ('round_robin', 'fixed_matches') and public.is_admin())
);

-- Anyone can update casual cycles (repeat cycle / status); only admins update tournaments.
drop policy if exists "Update casual sessions or admin tournaments" on public.club_sessions;
create policy "Update casual sessions or admin tournaments"
on public.club_sessions for update
to anon, authenticated
using (
  (kind = 'casual' and expires_at > now())
  or public.is_admin()
)
with check (
  (kind = 'casual' and expires_at is not null)
  or (kind in ('round_robin', 'fixed_matches') and public.is_admin())
);

-- Anyone can delete expired/casual cycles? Keep deletes admin-only except casual cycles.
drop policy if exists "Delete casual sessions or admin tournaments" on public.club_sessions;
create policy "Delete casual sessions or admin tournaments"
on public.club_sessions for delete
to anon, authenticated
using (kind = 'casual' or public.is_admin());

-- Read scheduled match slots belonging to visible sessions.
drop policy if exists "Public read club session matches" on public.club_session_matches;
create policy "Public read club session matches"
on public.club_session_matches for select
to anon, authenticated
using (
  exists (
    select 1 from public.club_sessions s
    where s.id = session_id
      and (s.expires_at is null or s.expires_at > now())
  )
);

-- Insert slots when creating/repeating a casual cycle, when admin manages a tournament,
-- or when auto-generating semi-final / final slots for a knockout tournament.
drop policy if exists "Insert casual slots or admin tournament slots" on public.club_session_matches;
create policy "Insert casual slots or admin tournament slots"
on public.club_session_matches for insert
to anon, authenticated
with check (
  exists (
    select 1 from public.club_sessions s
    where s.id = session_id
      and (
        (s.kind = 'casual' and s.expires_at > now())
        or public.is_admin()
        or (s.has_knockouts = true and stage in ('semi_final', 'final'))
      )
  )
);

-- Update slot status (e.g. completing after recording a match or skipping).
-- Anyone may complete a pending match (since anyone can record a match);
-- admins can update any tournament slot.
drop policy if exists "Update club session matches" on public.club_session_matches;
create policy "Update club session matches"
on public.club_session_matches for update
to anon, authenticated
using (
  exists (
    select 1 from public.club_sessions s
    where s.id = session_id
      and (s.expires_at is null or s.expires_at > now())
  )
)
with check (
  exists (
    select 1 from public.club_sessions s
    where s.id = session_id
      and (s.expires_at is null or s.expires_at > now())
  )
);

-- Delete slots only for casual cycles or by admins.
drop policy if exists "Delete casual slots or admin tournament slots" on public.club_session_matches;
create policy "Delete casual slots or admin tournament slots"
on public.club_session_matches for delete
to anon, authenticated
using (
  exists (
    select 1 from public.club_sessions s
    where s.id = session_id
      and (s.kind = 'casual' or public.is_admin())
  )
);
