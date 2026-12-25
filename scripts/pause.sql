-- Pause: Admin hält Song und Timer an. Solange pausiert ist, steht die Zeit für Punkte und Fristen still;
-- beim Weiterspielen wird der Phasenstart um die Pausendauer verschoben.
alter table rooms add column if not exists paused_at timestamptz;

create or replace function public.set_pause(p_room uuid, p_secret uuid, p_paused boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_room rooms%rowtype;
  v_gap interval;
begin
  if not exists (select 1 from room_secrets s where s.room_id = p_room and s.host_secret = p_secret) then
    raise exception 'Nicht berechtigt';
  end if;
  select * into v_room from rooms where id = p_room for update;
  if v_room.status <> 'playing' then return; end if;
  if p_paused then
    if v_room.paused_at is null and v_room.phase in ('song', 'player') then
      update rooms set paused_at = now() where id = p_room;
    end if;
  elsif v_room.paused_at is not null then
    v_gap := now() - v_room.paused_at;
    update rooms set
      paused_at = null,
      round_started_at = case when phase = 'song' then round_started_at + v_gap else round_started_at end,
      player_phase_started_at = case when phase = 'player' then player_phase_started_at + v_gap else player_phase_started_at end
      where id = p_room;
  end if;
end $$;
grant execute on function public.set_pause(uuid, uuid, boolean) to anon, authenticated;

-- Phasen- oder Statuswechsel beendet eine Pause automatisch
create or replace function public._clear_pause() returns trigger language plpgsql as $$
begin
  if new.phase is distinct from old.phase or new.status is distinct from old.status then
    new.paused_at := null;
  end if;
  return new;
end $$;
drop trigger if exists rooms_clear_pause on rooms;
create trigger rooms_clear_pause before update on rooms for each row execute function public._clear_pause();

-- Jahr-Frist verlängert sich um eine laufende Pause (Restzeit bleibt eingefroren)
create or replace function public._player_stage_deadline(p_room rooms, p_player uuid)
returns timestamptz language sql stable security definer set search_path to 'public' as $$
  select case when p_room.phase = 'player'
    then p_room.player_phase_started_at + interval '15 seconds' + (now() - coalesce(p_room.paused_at, now()))
    else null end
$$;

-- Song-Antwort: während einer Pause zählt die Zeit bis zum Pausenstart
CREATE OR REPLACE FUNCTION public.submit_answer(p_player uuid, p_song integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_room rooms%rowtype;
  v_current int;
  v_elapsed double precision;
  v_correct boolean;
  v_points int := 0;
begin
  select r.* into v_room from rooms r join players p on p.room_id = r.id where p.id = p_player;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  if v_room.status <> 'playing' or v_room.phase <> 'song' then raise exception 'Song-Zeit ist vorbei'; end if;
  v_elapsed := extract(epoch from (coalesce(v_room.paused_at, now()) - v_room.round_started_at));
  if v_elapsed > v_room.round_duration + 1.5 then raise exception 'Zeit ist abgelaufen'; end if;
  select current_song_id into v_current from room_secrets where room_id = v_room.id;
  v_correct := (p_song = v_current);
  if v_correct then
    v_points := greatest(1, ceil(v_room.round_duration - v_elapsed))::int;
  end if;
  insert into answers(room_id, player_id, round, song_id, correct, points)
    values (v_room.id, p_player, v_room.round, p_song, v_correct, v_points)
    on conflict (player_id, round) do nothing;
  if not found then raise exception 'Du hast schon geantwortet'; end if;
  update players set last_answered_round = v_room.round where id = p_player;
end $function$;

CREATE OR REPLACE FUNCTION public.submit_other_answer(p_player uuid, p_label text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_room rooms%rowtype;
  v_elapsed double precision;
begin
  select r.* into v_room from rooms r join players p on p.room_id = r.id where p.id = p_player;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  if v_room.status <> 'playing' or v_room.phase <> 'song' then raise exception 'Song-Zeit ist vorbei'; end if;
  v_elapsed := extract(epoch from (coalesce(v_room.paused_at, now()) - v_room.round_started_at));
  if v_elapsed > v_room.round_duration + 2 then raise exception 'Zeit ist abgelaufen'; end if;
  insert into answers(room_id, player_id, round, song_id, label, correct, points)
    values (v_room.id, p_player, v_room.round, null, left(p_label, 200), false, 0)
    on conflict (player_id, round) do nothing;
  if not found then raise exception 'Du hast schon geantwortet'; end if;
  update players set last_answered_round = v_room.round where id = p_player;
end $function$;
