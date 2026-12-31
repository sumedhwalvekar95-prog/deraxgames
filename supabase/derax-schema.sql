-- DERAX GAMES Supabase migration
-- Run in Supabase SQL Editor. This extends the players table created earlier.
alter table public.players add column if not exists guest_id text unique;
alter table public.players add column if not exists email text;
alter table public.players add column if not exists total_games_played bigint not null default 0;
alter table public.players add column if not exists total_score bigint not null default 0;
create index if not exists game_scores_game_score_idx on public.game_scores(game_slug, score desc);
create index if not exists game_scores_player_idx on public.game_scores(player_id);
create or replace function public.get_leaderboard(game text)
returns table(username text, high_score bigint)
language sql security definer set search_path = '' as $$
 select p.username, max(s.score)::bigint as high_score
 from public.players p join public.game_scores s on s.player_id=p.id
 where s.game_slug=game group by p.id,p.username
 order by max(s.score) desc limit 100;
$$;
revoke all on function public.get_leaderboard(text) from public;
grant execute on function public.get_leaderboard(text) to anon, authenticated;
