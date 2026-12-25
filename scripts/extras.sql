-- Ergänzungen: Avatar, Spiel jederzeit beenden, Song-Rotation
-- Avatar (Emoji) pro Spieler, wird beim Beitreten gewählt
alter table public.players add column if not exists avatar text not null default '⛷️';

drop function if exists public.join_room(text, text);
create function public.join_room(p_code text, p_name text, p_avatar text default '⛷️')
 returns table(player_id uuid, room_id uuid)
 language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_room rooms%rowtype;
  v_player uuid;
  v_name text := left(trim(p_name), 20);
  v_avatar text := coalesce(nullif(left(trim(coalesce(p_avatar, '')), 8), ''), '⛷️');
begin
  if v_name = '' then raise exception 'Bitte einen Namen eingeben'; end if;
  select * into v_room from rooms r where r.code = upper(trim(p_code));
  if not found then raise exception 'Raum nicht gefunden'; end if;
  if v_room.status = 'finished' then raise exception 'Das Spiel ist schon vorbei'; end if;
  select p.id into v_player from players p where p.room_id = v_room.id and lower(p.name) = lower(v_name);
  if v_player is null then
    insert into players(room_id, name, avatar) values (v_room.id, v_name, v_avatar) returning id into v_player;
  else
    update players set avatar = v_avatar, left_at = null where id = v_player;
  end if;
  return query select v_player, v_room.id;
end $function$;
grant execute on function public.join_room(text, text, text) to anon, authenticated;

-- Spiel jederzeit beenden, auch mitten in einer Runde
create or replace function public.finish_game(p_room uuid, p_secret uuid)
 returns void
 language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not exists (select 1 from room_secrets s where s.room_id = p_room and s.host_secret = p_secret) then
    raise exception 'Nicht berechtigt';
  end if;
  update rooms set status = 'finished' where id = p_room;
end $function$;

-- Song-Rotation: wann lief welcher Song zuletzt? (Song einer laufenden Runde wird nicht verraten)
create or replace function public.song_history()
 returns table(song_id integer, last_played timestamptz)
 language sql stable security definer set search_path to 'public'
as $function$
  select u.id, max(r.created_at)
  from room_secrets s
  join rooms r on r.id = s.room_id
  cross join lateral unnest(
    case when r.status = 'playing'
      then s.played_song_ids[1:greatest(coalesce(array_length(s.played_song_ids, 1), 0) - 1, 0)]
      else s.played_song_ids end
  ) as u(id)
  where u.id > 1000
  group by u.id;
$function$;
grant execute on function public.song_history() to anon, authenticated;

-- Song-Rotation zurücksetzen: nur Spiele nach diesem Zeitpunkt zählen als "gespielt"
create table if not exists public.app_settings (key text primary key, value text not null);
alter table public.app_settings enable row level security;
insert into public.app_settings (key, value) values ('history_reset_at', now()::text)
  on conflict (key) do update set value = excluded.value;
-- (song_history() filtert zusätzlich: r.created_at > history_reset_at)

-- Aussteigen: Spieler verschwindet aus Tabelle und "Wer hat getippt", Punkte bleiben gespeichert.
-- Wieder beitreten mit gleichem Namen holt ihn zurück (join_room setzt left_at = null).
alter table players add column if not exists left_at timestamptz;

create or replace function public.leave_room(p_player uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update players set left_at = now() where id = p_player and left_at is null;
end $$;
grant execute on function public.leave_room(uuid) to anon, authenticated;
