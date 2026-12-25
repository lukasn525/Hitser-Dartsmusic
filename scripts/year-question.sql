-- Kappl Hitster: Jahr-Frage statt Darts-Spieler-Frage.
-- year_mode 'choice' = 4 Jahre zur Auswahl (+ 50:50-Joker), Punkte = Restsekunden
-- year_mode 'exact'  = Jahr eintippen, 15 Punkte exakt, je Jahr Abstand 3 weniger (ab 5 Jahren 0)

alter table public.songs add column if not exists year int;
alter table public.rooms add column if not exists year_mode text not null default 'choice';
alter table public.rooms drop constraint if exists rooms_year_mode_check;
alter table public.rooms add constraint rooms_year_mode_check check (year_mode in ('choice', 'exact'));

drop function if exists public.create_room(integer, integer);
create function public.create_room(p_total_rounds integer default 10, p_duration integer default 30, p_year_mode text default 'choice')
 returns table(room_id uuid, code text, host_secret uuid)
 language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_code text;
  v_room uuid;
  v_secret uuid;
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  i int;
begin
  loop
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from rooms r where r.code = v_code);
  end loop;
  insert into rooms(code, total_rounds, round_duration, year_mode)
    values (v_code, greatest(1, least(p_total_rounds, 50)), greatest(10, least(p_duration, 120)),
            case when p_year_mode = 'exact' then 'exact' else 'choice' end)
    returning id into v_room;
  insert into room_secrets(room_id) values (v_room) returning room_secrets.host_secret into v_secret;
  return query select v_room, v_code, v_secret;
end $function$;
grant execute on function public.create_room(integer, integer, text) to anon, authenticated;

create or replace function public.start_round(p_room uuid, p_secret uuid, p_song integer)
 returns void
 language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_room rooms%rowtype;
  v_year int;
  v_max int := extract(year from now())::int;
  v_options text[];
begin
  if not exists (select 1 from room_secrets s where s.room_id = p_room and s.host_secret = p_secret) then
    raise exception 'Nicht berechtigt';
  end if;
  select * into v_room from rooms where id = p_room for update;
  if v_room.status not in ('lobby','reveal') then raise exception 'Runde läuft bereits'; end if;
  if v_room.round >= v_room.total_rounds then raise exception 'Alle Runden gespielt'; end if;
  select year into v_year from songs where id = p_song and active;
  if v_year is null then raise exception 'Unbekannter Song'; end if;

  -- Auswahl: richtiges Jahr + 3 falsche aus ±12 Jahren (nähere Jahre wahrscheinlicher), aufsteigend sortiert.
  -- Beim Eintippen gibt es keine Optionen (sonst stünde die Lösung in der Antwort an die Handys).
  if v_room.year_mode = 'choice' then
    select array_agg(y::text order by y) into v_options from (
      select v_year as y
      union all
      (select c from generate_series(greatest(1950, v_year - 12), least(v_max, v_year + 12)) c
        where c <> v_year order by random() * (1 + abs(c - v_year) / 4.0) limit 3)
    ) x;
  end if;

  update room_secrets set current_song_id = p_song, played_song_ids = array_append(played_song_ids, p_song),
    player_options = v_options
    where room_id = p_room;
  update players set last_round_points = 0, last_round_correct = null, last_round_player_correct = null
    where room_id = p_room;
  update rooms set status = 'playing', phase = 'song', player_phase_started_at = null,
    round = round + 1, round_started_at = now(), revealed_song_id = null
    where id = p_room;
end $function$;

create or replace function public.use_joker(p_player uuid)
 returns text[]
 language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_room rooms%rowtype;
  v_deadline timestamptz;
  v_options text[];
  v_year int;
  v_keep_wrong text;
  v_ans answers%rowtype;
begin
  select r.* into v_room from rooms r join players p on p.room_id = r.id where p.id = p_player;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  if v_room.status <> 'playing' then raise exception 'Gerade läuft keine Runde'; end if;
  if v_room.year_mode <> 'choice' then raise exception 'Joker gibt es nur bei der Auswahl'; end if;
  v_deadline := public._player_stage_deadline(v_room, p_player);
  if v_deadline is null then raise exception 'Erst den Song beantworten'; end if;
  if now() > v_deadline + interval '2 seconds' then raise exception 'Zeit ist abgelaufen'; end if;
  if (select jokers_left from players where id = p_player) <= 0 then raise exception 'Keine Joker mehr übrig'; end if;

  select * into v_ans from answers where player_id = p_player and round = v_room.round;
  if found and v_ans.player_guess is not null then raise exception 'Du hast schon geantwortet'; end if;
  if found and v_ans.joker_used then raise exception 'Joker in dieser Runde schon benutzt'; end if;

  select s.player_options, so.year into v_options, v_year
    from room_secrets s join songs so on so.id = s.current_song_id where s.room_id = v_room.id;
  select o into v_keep_wrong from unnest(v_options) o where o <> v_year::text order by random() limit 1;

  insert into answers(room_id, player_id, round, song_id, correct, points, joker_used)
    values (v_room.id, p_player, v_room.round, null, false, 0, true)
    on conflict (player_id, round) do update set joker_used = true;
  update players set jokers_left = jokers_left - 1 where id = p_player;

  return array(select o from unnest(v_options) o where o in (v_year::text, v_keep_wrong));
end $function$;

create or replace function public.submit_player_answer(p_player uuid, p_name text)
 returns void
 language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_room rooms%rowtype;
  v_deadline timestamptz;
  v_options text[];
  v_year int;
  v_guess text := trim(p_name);
  v_diff int;
  v_correct boolean;
  v_points int := 0;
begin
  select r.* into v_room from rooms r join players p on p.room_id = r.id where p.id = p_player;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  if v_room.status <> 'playing' then raise exception 'Gerade läuft keine Runde'; end if;
  v_deadline := public._player_stage_deadline(v_room, p_player);
  if v_deadline is null then raise exception 'Erst den Song beantworten'; end if;
  if now() > v_deadline + interval '1.5 seconds' then raise exception 'Zeit ist abgelaufen'; end if;

  select s.player_options, so.year into v_options, v_year
    from room_secrets s join songs so on so.id = s.current_song_id where s.room_id = v_room.id;

  if v_room.year_mode = 'exact' then
    if v_guess !~ '^[0-9]{4}$' then raise exception 'Bitte ein Jahr mit vier Ziffern eingeben'; end if;
    v_diff := abs(v_guess::int - v_year);
    v_correct := v_diff = 0;
    v_points := greatest(0, 15 - 3 * v_diff);
  else
    if not (v_guess = any(v_options)) then raise exception 'Ungültige Auswahl'; end if;
    v_correct := v_guess = v_year::text;
    if v_correct then
      v_points := least(15, greatest(1, ceil(extract(epoch from (v_deadline - now()))))::int);
    end if;
  end if;

  insert into answers(room_id, player_id, round, song_id, correct, points,
                      player_guess, player_correct, player_points, player_answered_at)
    values (v_room.id, p_player, v_room.round, null, false, 0,
            v_guess, v_correct, v_points, now())
    on conflict (player_id, round) do update set
      player_guess = excluded.player_guess,
      player_correct = excluded.player_correct,
      player_points = excluded.player_points,
      player_answered_at = excluded.player_answered_at
    where answers.player_guess is null;
  if not found then raise exception 'Du hast schon geantwortet'; end if;
  update players set last_player_round = v_room.round where id = p_player;
end $function$;
