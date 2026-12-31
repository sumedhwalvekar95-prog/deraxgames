-- DERAX GAMES: safe player identity, score tracking and leaderboard migration
-- Run this in Supabase SQL Editor before deploying the Edge Function.
alter table public.players add column if not exists email text;
alter table public.players add column if not exists total_games_played bigint not null default 0;
alter table public.players add column if not exists total_score bigint not null default 0;
create unique index if not exists players_auth_user_id_uidx on public.players(auth_user_id);
create index if not exists game_scores_game_score_idx on public.game_scores(game_slug, score desc);
create index if not exists game_scores_player_idx on public.game_scores(player_id);

create or replace function public.get_leaderboard(game text)
returns table(username text, high_score bigint)
language sql security definer set search_path = '' as $$
 select p.username, max(s.score)::bigint as high_score
 from public.players p join public.game_scores s on s.player_id=p.id
 where s.game_slug=game
 group by p.id,p.username
 order by max(s.score) desc limit 100;
$$;
revoke all on function public.get_leaderboard(text) from public;
grant execute on function public.get_leaderboard(text) to anon, authenticated;

create or replace function public.record_player_game(p_player_id uuid, p_score bigint)
returns void language sql security definer set search_path = '' as $$
 update public.players set total_games_played=total_games_played+1,
 total_score=total_score+p_score, last_seen=now() where id=p_player_id;
$$;
revoke all on function public.record_player_game(uuid,bigint) from public;
grant execute on function public.record_player_game(uuid,bigint) to service_role;
