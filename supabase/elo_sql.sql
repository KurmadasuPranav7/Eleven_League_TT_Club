-- ============================================================================
-- ELO (Glicko-style) for the Eleven Point League
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- How it works
--   * players get stored totals: elo, rd (uncertainty), matches_played,
--     matches_won, points_won, points_lost, last_played_at
--   * matches get the ELO before/after for both players (for the match log)
--   * recompute_ratings() replays every match in order and rewrites all of the
--     above. A trigger runs it whenever a match or its games change, so
--     recordMatch() and deleteMatch() in the app need NO code changes, and
--     deleting a match correctly rewinds everyone's rating.
--   * Players cannot edit the rating columns from the client.
--
-- Tuning constants (change in the two functions below, then re-run this file):
--   start rating 500, start uncertainty (RD) 350, minimum RD 30,
--   inactivity growth c = 34.6 per week, max move per match = 100 (tanh cap)
-- ============================================================================

-- 1. Columns ------------------------------------------------------------------
alter table public.players
  add column if not exists elo            numeric(8,2) not null default 500,
  add column if not exists rd             numeric(6,2) not null default 350,
  add column if not exists matches_played int          not null default 0,
  add column if not exists matches_won    int          not null default 0,
  add column if not exists points_won     int          not null default 0,
  add column if not exists points_lost    int          not null default 0,
  add column if not exists last_played_at timestamptz;

alter table public.matches
  add column if not exists player1_elo_before numeric(8,2),
  add column if not exists player1_elo_after  numeric(8,2),
  add column if not exists player2_elo_before numeric(8,2),
  add column if not exists player2_elo_after  numeric(8,2);

-- 2. Glicko update for one player in one match --------------------------------
--    r, rd   : this player's rating and uncertainty (before the match)
--    ro, rdo : opponent's rating and uncertainty
--    s       : 1 = this player won, 0 = lost
create or replace function public._glicko(
  r float8, rd float8, ro float8, rdo float8, s float8,
  out new_r float8, out new_rd float8)
language sql immutable as $$
  with c as (
    select ln(10::float8) / 400::float8 as q
  ), g as (
    select q, 1 / sqrt(1 + 3 * q * q * rdo * rdo / (pi() * pi())) as gj from c
  ), e as (
    select q, gj, 1 / (1 + power(10::float8, -gj * (r - ro) / 400::float8)) as ev from g
  ), v as (
    select q, gj, ev, 1 / (1 / (rd * rd) + q * q * gj * gj * ev * (1 - ev)) as vv from e
  )
  -- tanh soft cap: the rating can move by less than 100 in a single match
  select r + 100 * tanh(q * vv * gj * (s - ev) / 100),
         greatest(30::float8, sqrt(vv))
  from v
$$;

-- 3. Replay every match and rewrite ratings + totals --------------------------
create or replace function public.recompute_ratings()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m   record;
  a   record;
  b   record;
  ra  record;
  rb  record;
  rda float8;
  rdb float8;
  sa  float8;
  pts1 int;
  pts2 int;
begin
  perform pg_advisory_xact_lock(hashtext('recompute_ratings'));

  drop table if exists pg_temp._r;
  create temp table _r on commit drop as
    select id,
           500::float8 as elo,
           350::float8 as rd,
           null::timestamptz as last_at,
           0 as mp, 0 as mw, 0 as pw, 0 as pl
    from players;

  for m in
    select id, player1_id, player2_id, winner_id, played_at
    from matches
    order by played_at, id
  loop
    select * into a from _r where id = m.player1_id;
    select * into b from _r where id = m.player2_id;
    if a.id is null or b.id is null then continue; end if;

    -- uncertainty grows with time away (c = 34.6 per week, capped at 350)
    rda := least(350, sqrt(a.rd * a.rd + 34.6 * 34.6 *
             greatest(0, extract(epoch from (m.played_at - coalesce(a.last_at, m.played_at))) / 604800.0)));
    rdb := least(350, sqrt(b.rd * b.rd + 34.6 * 34.6 *
             greatest(0, extract(epoch from (m.played_at - coalesce(b.last_at, m.played_at))) / 604800.0)));

    sa := case when m.winner_id = m.player1_id then 1 else 0 end;

    select * into ra from public._glicko(a.elo, rda, b.elo, rdb, sa);
    select * into rb from public._glicko(b.elo, rdb, a.elo, rda, 1 - sa);

    select coalesce(sum(player1_points), 0), coalesce(sum(player2_points), 0)
      into pts1, pts2
      from match_games where match_id = m.id;

    update matches set
      player1_elo_before = a.elo, player1_elo_after = greatest(0, ra.new_r),
      player2_elo_before = b.elo, player2_elo_after = greatest(0, rb.new_r)
    where id = m.id;

    update _r set elo = greatest(0, ra.new_r), rd = ra.new_rd, last_at = m.played_at,
                  mp = mp + 1, mw = mw + sa::int, pw = pw + pts1, pl = pl + pts2
    where id = m.player1_id;

    update _r set elo = greatest(0, rb.new_r), rd = rb.new_rd, last_at = m.played_at,
                  mp = mp + 1, mw = mw + (1 - sa)::int, pw = pw + pts2, pl = pl + pts1
    where id = m.player2_id;
  end loop;

  update players p set
    elo = round(r.elo::numeric, 2),
    rd = round(r.rd::numeric, 2),
    matches_played = r.mp,
    matches_won = r.mw,
    points_won = r.pw,
    points_lost = r.pl,
    last_played_at = r.last_at
  from _r r
  where r.id = p.id;
end;
$$;

-- 4. Triggers: recalculate whenever matches or games change --------------------
create or replace function public.trg_recompute_ratings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 then return null; end if;
  perform public.recompute_ratings();
  return null;
end;
$$;

drop trigger if exists recompute_after_games on public.match_games;
create trigger recompute_after_games
  after insert or update or delete on public.match_games
  for each statement execute function public.trg_recompute_ratings();

drop trigger if exists recompute_after_matches on public.matches;
create trigger recompute_after_matches
  after insert or delete or update of player1_id, player2_id, winner_id, played_at on public.matches
  for each statement execute function public.trg_recompute_ratings();

-- 5. Players can't write their own rating fields from the app ------------------
create or replace function public.protect_player_stats()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.elo := 500; new.rd := 350; new.matches_played := 0; new.matches_won := 0;
      new.points_won := 0; new.points_lost := 0; new.last_played_at := null;
    elsif new.elo is distinct from old.elo
       or new.rd is distinct from old.rd
       or new.matches_played is distinct from old.matches_played
       or new.matches_won is distinct from old.matches_won
       or new.points_won is distinct from old.points_won
       or new.points_lost is distinct from old.points_lost
       or new.last_played_at is distinct from old.last_played_at then
      raise exception 'Rating fields are managed automatically';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_player_stats on public.players;
create trigger protect_player_stats
  before insert or update on public.players
  for each row execute function public.protect_player_stats();

-- 6. Nobody can call the recalculation directly from the app --------------------
revoke all on function public.recompute_ratings()      from public, anon, authenticated;
revoke all on function public.trg_recompute_ratings()  from public, anon, authenticated;

-- 7. Backfill ratings from all existing matches ---------------------------------
select public.recompute_ratings();