# DERAX GAMES Supabase integration

## Included
- Shared player panel on the NEXORA, COSMOS and DEADFALL launch pages.
- Guest identity stored per browser and email/password registration/sign-in.
- Per-game leaderboard display and score submission hooks.
- SQL migration and Supabase Edge Function.

## Required setup (cannot be completed from the ZIP alone)
1. In Supabase SQL Editor, run `supabase/derax-schema.sql`.
2. Install Supabase CLI and link this folder to your Supabase project.
3. Set Edge Function secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Supabase (service role key must never be placed in website files).
4. Deploy: `supabase functions deploy derax-game-api`.
5. Test guest identity, email sign-in, one completed game, and leaderboard.

## Important limitation
The current game score values are read from the game-over UI and submitted by the browser. The Edge Function validates ranges and player identity, but it cannot prove that a client-reported score is legitimate. Competitive anti-cheat requires authoritative server-side game simulation/validation. Do not advertise these scores as cheat-proof.

The shared launcher pages are static GitHub Pages files; Supabase auth works in browser with the publishable key. The service-role key is used only by the Edge Function.
