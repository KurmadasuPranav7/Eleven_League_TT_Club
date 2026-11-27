-- Eleven Point League - Supabase Database Schema
-- Run this entire script in your Supabase Project -> SQL Editor.

create extension if not exists pgcrypto;

-- 1. Public player profiles (NO phone column here so phone numbers stay private)
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  name text not null check (char_length(trim(name)) between 2 and 60),
  expertise text not null default 'Intermediate'
    check (expertise in ('Beginner', 'Intermediate', 'Advanced', 'Club Pro')),
  play_style text
    check (play_style is null or play_style in ('Shakehand', 'Penhold', 'Other')),
  visit_frequency text
    check (visit_frequency is null or visit_frequency in ('Daily', 'Weekly', 'Weekends')),
  bio text check (bio is null or char_length(bio) <= 240),
  role text not null default 'member' check (role in ('member', 'admin')),
  created_at timestamptz not null default now()
);

-- 2. Private player telephone numbers (Admin-only visibility)
create table if not exists public.player_contacts (
  player_id uuid primary key references public.players(id) on delete cascade,
  phone text not null unique check (char_length(trim(phone)) >= 6),
  created_at timestamptz not null default now()
);

-- 3. Matches (Always 11-point games, odd best-of format: 1, 3, 5, 7, 9, or custom odd)
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  player1_id uuid not null references public.players(id) on delete restrict,
  player2_id uuid not null references public.players(id) on delete restrict,
  referee_id uuid references public.players(id) on delete set null,
  best_of integer not null check (best_of >= 1 and best_of <= 21 and best_of % 2 = 1),
  winner_id uuid not null references public.players(id) on delete restrict,
  played_at timestamptz not null default now(),
  notes text check (notes is null or char_length(notes) <= 240),
  check (player1_id <> player2_id),
  check (winner_id = player1_id or winner_id = player2_id)
);

-- 4. Individual games within a match (only played games are stored; unplayed games are nullified)
create table if not exists public.match_games (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  game_number integer not null check (game_number >= 1),
  player1_points integer not null check (player1_points >= 0),
  player2_points integer not null check (player2_points >= 0),
  unique (match_id, game_number)
);

create index if not exists idx_matches_played_at on public.matches(played_at desc);
create index if not exists idx_matches_player1 on public.matches(player1_id);
create index if not exists idx_matches_player2 on public.matches(player2_id);
create index if not exists idx_match_games_match on public.match_games(match_id);

-- Helper: check if the current authenticated user is an admin
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.players
    where auth_user_id = auth.uid()
      and role = 'admin'
  );
$$;

-- Trigger: first player to sign up becomes admin automatically; subsequent sign-ups default to member
create or replace function public.assign_initial_admin_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.players) then
    new.role := 'admin';
  else
    new.role := 'member';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_assign_initial_admin_role on public.players;
create trigger trg_assign_initial_admin_role
before insert on public.players
for each row
execute function public.assign_initial_admin_role();

-- Trigger: prevent non-admins from escalating their own role on update
create or replace function public.protect_player_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Only admins can change player roles.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_player_role on public.players;
create trigger trg_protect_player_role
before update on public.players
for each row
execute function public.protect_player_role();

-- Atomic RPC: record a validated 11-point match and its played games in one transaction
create or replace function public.record_match(
  p_player1_id uuid,
  p_player2_id uuid,
  p_referee_id uuid,
  p_best_of integer,
  p_games jsonb,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_needed integer;
  v_p1_wins integer := 0;
  v_p2_wins integer := 0;
  v_game jsonb;
  v_game_num integer := 0;
  v_p1_pts integer;
  v_p2_pts integer;
  v_high integer;
  v_low integer;
  v_winner_id uuid;
  v_match_id uuid;
begin
  if p_player1_id = p_player2_id then
    raise exception 'Player 1 and Player 2 must be different players.';
  end if;

  if p_best_of < 1 or p_best_of > 21 or (p_best_of % 2) = 0 then
    raise exception 'Match format must be an odd number of games (1 to 21).';
  end if;

  if p_games is null or jsonb_typeof(p_games) <> 'array' or jsonb_array_length(p_games) = 0 then
    raise exception 'At least one completed game is required.';
  end if;

  v_needed := (p_best_of + 1) / 2;

  for v_game in select * from jsonb_array_elements(p_games)
  loop
    -- Stop accepting games once a player has clinched the match (remaining games nullified)
    if v_p1_wins >= v_needed or v_p2_wins >= v_needed then
      exit;
    end if;

    v_game_num := v_game_num + 1;
    v_p1_pts := (v_game->>'player1_points')::integer;
    v_p2_pts := (v_game->>'player2_points')::integer;

    if v_p1_pts < 0 or v_p2_pts < 0 then
      raise exception 'Points cannot be negative.';
    end if;

    v_high := greatest(v_p1_pts, v_p2_pts);
    v_low := least(v_p1_pts, v_p2_pts);

    -- Standard 11-point table tennis rule: at least 11 points and lead by >= 2
    if v_high < 11 or (v_high - v_low) < 2 then
      raise exception 'Game % (%-%) is invalid: winner must score at least 11 and lead by 2.', v_game_num, v_p1_pts, v_p2_pts;
    end if;

    if v_high > 11 and (v_high - v_low) <> 2 then
      raise exception 'Game % (%-%) is invalid: deuce games must end with a 2-point margin.', v_game_num, v_p1_pts, v_p2_pts;
    end if;

    if v_p1_pts > v_p2_pts then
      v_p1_wins := v_p1_wins + 1;
    else
      v_p2_wins := v_p2_wins + 1;
    end if;
  end loop;

  if v_p1_wins < v_needed and v_p2_wins < v_needed then
    raise exception 'Match is incomplete: a player must win % game(s) in a Best-of-% match.', v_needed, p_best_of;
  end if;

  v_winner_id := case when v_p1_wins >= v_needed then p_player1_id else p_player2_id end;

  insert into public.matches (player1_id, player2_id, referee_id, best_of, winner_id, notes)
  values (p_player1_id, p_player2_id, p_referee_id, p_best_of, v_winner_id, nullif(trim(coalesce(p_notes, '')), ''))
  returning id into v_match_id;

  -- Insert only the played games up to the clinching game
  v_p1_wins := 0;
  v_p2_wins := 0;
  v_game_num := 0;

  for v_game in select * from jsonb_array_elements(p_games)
  loop
    if v_p1_wins >= v_needed or v_p2_wins >= v_needed then
      exit;
    end if;

    v_game_num := v_game_num + 1;
    v_p1_pts := (v_game->>'player1_points')::integer;
    v_p2_pts := (v_game->>'player2_points')::integer;

    insert into public.match_games (match_id, game_number, player1_points, player2_points)
    values (v_match_id, v_game_num, v_p1_pts, v_p2_pts);

    if v_p1_pts > v_p2_pts then
      v_p1_wins := v_p1_wins + 1;
    else
      v_p2_wins := v_p2_wins + 1;
    end if;
  end loop;

  return v_match_id;
end;
$$;

grant execute on function public.record_match(uuid, uuid, uuid, integer, jsonb, text) to anon, authenticated;

-- Row Level Security (RLS)
alter table public.players enable row level security;
alter table public.player_contacts enable row level security;
alter table public.matches enable row level security;
alter table public.match_games enable row level security;

-- Players: everyone can view public profiles; users can insert/update ONLY their own row; admins can update roles
drop policy if exists "Public read players" on public.players;
create policy "Public read players"
  on public.players for select
  using (true);

drop policy if exists "Users insert own player" on public.players;
create policy "Users insert own player"
  on public.players for insert
  to authenticated
  with check (auth.uid() = auth_user_id);

drop policy if exists "Users update own player" on public.players;
create policy "Users update own player"
  on public.players for update
  to authenticated
  using (auth.uid() = auth_user_id or public.is_admin())
  with check (auth.uid() = auth_user_id or public.is_admin());

-- Player Contacts (Telephone): ONLY Admins can select; authenticated user can insert/update their own phone
drop policy if exists "Admins read player contacts" on public.player_contacts;
create policy "Admins read player contacts"
  on public.player_contacts for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Users insert own contact" on public.player_contacts;
create policy "Users insert own contact"
  on public.player_contacts for insert
  to authenticated
  with check (
    exists (
      select 1 from public.players p
      where p.id = player_id and p.auth_user_id = auth.uid()
    )
  );

drop policy if exists "Users update own contact" on public.player_contacts;
create policy "Users update own contact"
  on public.player_contacts for update
  to authenticated
  using (
    exists (
      select 1 from public.players p
      where p.id = player_id and p.auth_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.players p
      where p.id = player_id and p.auth_user_id = auth.uid()
    )
  );

-- Matches & Games: anyone can read and record matches; only admins can delete matches
drop policy if exists "Public read matches" on public.matches;
create policy "Public read matches"
  on public.matches for select
  using (true);

drop policy if exists "Admins delete matches" on public.matches;
create policy "Admins delete matches"
  on public.matches for delete
  to authenticated
  using (public.is_admin());

drop policy if exists "Public read match games" on public.match_games;
create policy "Public read match games"
  on public.match_games for select
  using (true);
