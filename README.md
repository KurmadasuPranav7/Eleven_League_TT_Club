# Eleven Point League

Table tennis club tracker built with **React**, **TypeScript**, **React Router**, **Tailwind CSS**, and **Supabase**.

## Features
- **Club Sign-Up & Self-Service Profiles:** New members sign up with their Name, Telephone, TT Expertise, and a Passcode. Players can only edit their own profile, and telephone numbers are strictly visible to Admins only.
- **11-Point Match Recording:** Anyone can start and record a match between registered club players (1, 3, 5, 7, 9, or custom odd games), using either final game scores or a live referee `+1` / `-1` point counter.
- **Automatic Clinching & Nullified Games:** As soon as a player reaches the winning threshold (e.g. 2 wins in Best-of-3, 3 wins in Best-of-5), remaining games are nullified and excluded from career point totals.
- **Global Leaderboard & Head-to-Head Profiles:** Tracks career points scored/lost, 1-game/3-game/5-game wins, and per-opponent head-to-head stats (matches played, wins, win %, loss %, points won/lost, and current streak).

## Supabase Setup
1. Create a free project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql`, and run it.
3. Go to **Authentication -> Providers -> Email** and turn **Confirm email** OFF so players can sign up immediately with their telephone number and passcode.
4. Copy `.env.example` to `.env.local` and fill in your Supabase URL and Anon Key:
   ```env
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
   ```
5. The first person to sign up automatically receives the `admin` role. From `/admin`, you can promote another member (e.g., your brother) to Admin as well.

## Local Development
```sh
npm install
npm run dev
```
