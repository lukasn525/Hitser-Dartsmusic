-- Version 2: setzt scripts/setup.sql voraus und ergänzt alles mit ft2_ am Anfang
alter table public.ft_titles add column if not exists year int;
update public.ft_titles t set year = v.y from public.ft_songs s, (values (1,1977),(2,1981),(3,1975),(4,1993),(5,2001),(6,1982),(7,1978),(8,2003),(9,1962),(10,1996),(11,1976),(12,1984),(13,1985),(14,1997),(15,1987),(16,1986),(17,1984),(18,1994),(19,1968),(20,1966),(21,1972),(22,1994),(23,2000),(24,2001),(25,1994),(26,1992),(27,2011),(28,2001),(29,2014),(30,2010),(31,2012),(32,1978),(33,1997),(34,2002),(35,1983),(36,1978),(37,1963),(38,1977),(39,1981),(40,1963),(41,1974),(42,1973),(43,1998),(44,1995),(45,2013),(46,2011),(47,1994),(48,2007),(49,2005),(50,2001),(51,1989),(52,2016),(53,2008),(54,2017),(55,2010),(56,1993),(57,1982),(58,1983),(59,1985),(60,1989),(61,1980),(62,1984),(63,1990),(64,1987),(65,1970),(66,1981),(67,1975),(68,1974),(69,1974),(70,1969),(71,1999),(72,1971),(73,1978),(74,2013),(75,2000),(76,2003),(77,2013),(78,2015),(79,2006),(80,1966),(81,2018),(82,1999),(83,1998),(84,2004),(85,2000),(86,2002),(87,2021),(88,1978),(89,1959),(90,1997),(91,1963),(92,2010),(93,2010),(94,2016),(95,2016),(96,2013),(97,2005),(98,1990),(99,2014),(100,2008),(101,2002),(102,2015),(103,2007),(104,2010),(105,2011),(106,2000),(107,2005),(108,1998),(109,2004),(110,2001),(111,1998),(112,1997),(113,2003),(114,2004),(115,2013),(116,1999),(117,1997),(118,1985),(119,1982),(120,1987),(121,1974),(122,1968),(123,1976),(124,1966),(125,1964),(126,1981),(127,1979),(128,1984),(129,1984),(130,1971),(131,2019),(132,2019),(133,2022),(134,2021),(135,2020),(136,2017),(137,2017),(138,2023),(139,2014),(140,2010),(141,2006),(142,2007),(143,2004),(144,2010),(146,1999),(148,1981),(149,2013),(150,1999),(151,1989),(153,1973),(154,1959),(156,1974),(157,1966),(159,1987),(160,1982),(163,2004),(165,1980),(166,1985),(167,1987),(168,2013),(169,1960),(170,1973),(171,1967),(172,1984),(173,1990),(174,1990),(175,1985),(176,1982),(177,1984),(178,1991),(179,1999),(180,1996),(181,1980),(182,2015),(183,2014),(184,2001),(185,2016),(186,2016),(187,2018),(188,2023),(189,1968),(190,1979),(191,2003),(192,1991),(193,2008),(194,1999),(195,1993),(196,1995),(197,1985),(198,1990),(199,1993),(200,1939),(201,1960),(202,1965),(203,1961),(204,1992),(205,2001),(206,2009)) v(i,y) where s.id = v.i and t.name = s.titles[1];

create table public.ft2_rooms (
  id uuid primary key default gen_random_uuid(), code text unique not null, secret uuid not null default gen_random_uuid(),
  status text not null default 'lobby' check (status in ('lobby','playing','jahr','reveal','finished')),
  round int not null default 0, total_rounds int not null, duration int not null, opts jsonb not null default '{}',
  started_at timestamptz, song_id int references public.ft_songs(id), options text[], solution text, years int[], played text[] not null default '{}',
  created_at timestamptz not null default now());
create table public.ft2_players (
  id uuid primary key default gen_random_uuid(), room_id uuid not null references public.ft2_rooms(id) on delete cascade,
  name text not null, avatar text not null default '🎬', team text check (team in ('rot','blau')),
  score int not null default 0, points int not null default 0, base int not null default 0, bonus text[] not null default '{}',
  answer text, secs numeric, year_answer int, hidden text[], popcorn text, bet_round int, used text[] not null default '{}', prost text[] not null default '{}',
  streak int not null default 0, best_streak int not null default 0, hits int not null default 0, fastest numeric, created_at timestamptz not null default now());
create unique index ft2_players_room_name on public.ft2_players(room_id, lower(name));
create table public.ft2_hall (key text primary key, name text not null, avatar text not null, games int not null default 0, wins int not null default 0, points int not null default 0, best int not null default 0, last_at timestamptz not null default now());
alter table public.ft2_rooms enable row level security;
alter table public.ft2_players enable row level security;
alter table public.ft2_hall enable row level security;
revoke all on public.ft2_rooms, public.ft2_players, public.ft2_hall from anon, authenticated;

CREATE OR REPLACE FUNCTION public.ft2_blitz(r ft2_rooms, n integer)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce((r.opts->>'blitz')::boolean, false) and n % 4 = 0 and n < r.total_rounds $function$;

CREATE OR REPLACE FUNCTION public.ft2_finale(r ft2_rooms, n integer)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce((r.opts->>'finale')::boolean, false) and n = r.total_rounds $function$;

CREATE OR REPLACE FUNCTION public.ft2_halle()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(json_agg(json_build_object('name', name, 'avatar', avatar, 'games', games, 'wins', wins, 'points', points, 'best', best)), '[]'::json)
  from (select * from ft2_hall order by wins desc, points desc limit 50) x $function$;

CREATE OR REPLACE FUNCTION public.ft2_secs(r ft2_rooms)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case when r.status = 'jahr' then 10 when public.ft2_blitz(r, r.round) then 5 else r.duration end $function$;

CREATE OR REPLACE FUNCTION public.ft2_answer(p_player uuid, p_title text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft2_rooms; v_secs int; v_left double precision;
begin
  select rm.* into r from ft2_rooms rm join ft2_players p on p.room_id = rm.id where p.id = p_player for share of rm;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  v_secs := ft2_secs(r);
  v_left := v_secs - extract(epoch from now() - r.started_at);
  if r.status <> 'playing' or v_left < -1.5 then raise exception 'Zeit ist abgelaufen'; end if;
  if v_left > v_secs + 0.7 then raise exception 'Gleich geht es los'; end if;
  v_left := least(v_left, v_secs);
  if not (p_title = any(r.options)) then raise exception 'Ungültige Auswahl'; end if;
  update ft2_players set answer = p_title, secs = round((v_secs - v_left)::numeric, 1),
      base = case when p_title = r.solution then greatest(1, ceil(v_left))::int * case when ft2_blitz(r, r.round) then 4 else 1 end else 0 end
    where id = p_player and answer is null and not (p_title = any(coalesce(hidden, '{}')));
  if not found then raise exception 'Du hast schon geantwortet'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_create(p_rounds integer, p_duration integer, p_opts jsonb DEFAULT '{}'::jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_code text; r ft2_rooms; v_opts jsonb;
begin
  delete from ft2_rooms where created_at < now() - interval '2 days';
  select jsonb_object_agg(k, coalesce(p_opts->k = 'true'::jsonb, false)) into v_opts
    from unnest(array['finale','serie','buzzer','allein','halb','doppelt','popcorn','trinken','blitz','jahr','teams']) k;
  loop
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random()*24)::int, 1), '') into v_code from generate_series(1,4);
    exit when not exists (select 1 from ft2_rooms where code = v_code);
  end loop;
  insert into ft2_rooms(code, total_rounds, duration, opts) values (v_code, greatest(1, least(p_rounds, 40)), greatest(10, least(p_duration, 60)), v_opts) returning * into r;
  return json_build_object('code', r.code, 'secret', r.secret);
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_finish(p_code text, p_secret uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft2_rooms;
begin
  select * into r from ft2_rooms where code = p_code and secret = p_secret for update;
  if not found then raise exception 'Nicht berechtigt'; end if;
  if r.status = 'finished' then return; end if;
  -- In die Bestenliste kommen nur zu Ende gespielte Spiele ab zwei Spielern
  if r.status = 'reveal' and r.round = r.total_rounds and (select count(*) from ft2_players where room_id = r.id) > 1 then
    insert into ft2_hall as h (key, name, avatar, games, wins, points, best)
      select lower(name), name, avatar, 1, case when score > 0 and score = max(score) over () then 1 else 0 end, score, score from ft2_players where room_id = r.id
      on conflict (key) do update set name = excluded.name, avatar = excluded.avatar, games = h.games + 1, wins = h.wins + excluded.wins,
        points = h.points + excluded.points, best = greatest(h.best, excluded.best), last_at = now();
  end if;
  update ft2_rooms set status = 'finished' where id = r.id;
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_join(p_code text, p_name text, p_avatar text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft2_rooms; v_name text := left(trim(coalesce(p_name,'')), 20); v_id uuid; v_team text;
begin
  if v_name = '' then raise exception 'Bitte einen Namen eingeben'; end if;
  if p_avatar is null or p_avatar <> all(array['🍿','🎬','👽','🦖','🧙','🕵️','🦸','🧛','🤖','🦈','🚀','👑']) then p_avatar := '🎬'; end if;
  select * into r from ft2_rooms where code = upper(trim(p_code)) for update;
  if not found then raise exception 'Raum nicht gefunden'; end if;
  if r.status = 'finished' then raise exception 'Das Spiel ist schon vorbei'; end if;
  select id into v_id from ft2_players where room_id = r.id and lower(name) = lower(v_name);
  if v_id is null then
    if (r.opts->>'teams')::boolean then
      select case when count(*) filter (where team = 'rot') <= count(*) filter (where team = 'blau') then 'rot' else 'blau' end into v_team from ft2_players where room_id = r.id;
    end if;
    insert into ft2_players(room_id, name, avatar, team) values (r.id, v_name, p_avatar, v_team) returning id into v_id;
  else
    update ft2_players set avatar = p_avatar where id = v_id;
  end if;
  return json_build_object('player', v_id, 'code', r.code, 'name', v_name);
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_joker(p_player uuid, p_art text, p_ziel text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft2_rooms; p ft2_players;
begin
  select rm.* into r from ft2_rooms rm join ft2_players x on x.room_id = rm.id where x.id = p_player for share of rm;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  select * into p from ft2_players where id = p_player for update;
  if not coalesce((r.opts->>p_art)::boolean, false) or p_art not in ('halb','doppelt','popcorn','trinken') then raise exception 'Diesen Joker gibt es hier nicht'; end if;
  if p_art = any(p.used) then raise exception 'Diesen Joker hast du schon benutzt'; end if;
  if p_art = 'doppelt' then
    if r.status not in ('lobby','reveal') or r.round >= r.total_rounds then raise exception 'Setzen geht nur vor einer Runde'; end if;
    update ft2_players set bet_round = r.round + 1 where id = p_player;
  elsif p_art = 'trinken' then
    if r.status <> 'reveal' then raise exception 'Zuprosten geht nur nach einer Auflösung'; end if;
    update ft2_players set prost = prost || p.name where room_id = r.id and name = p_ziel and id <> p_player;
    if not found then raise exception 'Diesen Mitspieler gibt es nicht'; end if;
  else
    if r.status <> 'playing' then raise exception 'Gerade läuft keine Runde'; end if;
    if p_art = 'halb' then
      if p.answer is not null then raise exception 'Du hast schon getippt'; end if;
      update ft2_players set hidden = array(select o from unnest(r.options) o where o <> r.solution order by random() limit 2) where id = p_player;
    else
      if ft2_blitz(r, r.round) then raise exception 'In der Blitzrunde gibt es kein Popcorn'; end if;
      update ft2_players set popcorn = p.name where room_id = r.id and name = p_ziel and id <> p_player and answer is null and popcorn is null;
      if not found then raise exception 'Zu spät, da trifft das Popcorn nicht mehr'; end if;
    end if;
  end if;
  update ft2_players set used = used || p_art where id = p_player;
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_reveal(p_code text, p_secret uuid, p_from text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft2_rooms; p ft2_players; v_year int; n int; n_ok int; v_min numeric; v int; b text[]; s int; f boolean;
begin
  select * into r from ft2_rooms where code = p_code and secret = p_secret for update;
  if not found then raise exception 'Nicht berechtigt'; end if;
  if r.status <> p_from or r.status not in ('playing','jahr') then return; end if;
  if r.status = 'playing' and r.years is not null then
    update ft2_rooms set status = 'jahr', started_at = now() where id = r.id;
    return;
  end if;
  select year into v_year from ft_titles where name = r.solution;
  select count(*), count(*) filter (where base > 0), min(secs) filter (where base > 0) into n, n_ok, v_min from ft2_players where room_id = r.id;
  f := ft2_finale(r, r.round);
  for p in select * from ft2_players where room_id = r.id loop
    v := p.base; b := '{}'; s := case when p.base > 0 then p.streak + 1 else 0 end;
    if p.base > 0 then
      if (r.opts->>'buzzer')::boolean and n > 1 and p.secs = v_min then v := v + 5; b := b || 'Schnellster +5'::text; end if;
      if (r.opts->>'allein')::boolean and n > 1 and n_ok = 1 then v := v + 10; b := b || 'Alleinwisser +10'::text; end if;
      if (r.opts->>'serie')::boolean and s >= 3 then v := v + case when s >= 5 then 5 else 3 end; b := b || format('Serie +%s', case when s >= 5 then 5 else 3 end); end if;
    end if;
    if r.years is not null and p.year_answer = v_year then v := v + 5; b := b || 'Jahr +5'::text; end if;
    if f and v > 0 then v := v * 2; b := b || 'Finale ×2'::text; end if;
    if p.bet_round = r.round then
      if p.base > 0 then v := v * 2; b := b || 'Gesetzt ×2'::text; else v := v - 10; b := b || 'Gesetzt −10'::text; end if;
    end if;
    v := greatest(v, -p.score);
    update ft2_players set points = v, bonus = b, score = score + v, streak = s, best_streak = greatest(best_streak, s),
      hits = hits + case when p.base > 0 then 1 else 0 end, fastest = case when p.base > 0 then least(fastest, secs) else fastest end where id = p.id;
  end loop;
  update ft2_rooms set status = 'reveal' where id = r.id;
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_start(p_code text, p_secret uuid, p_song integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft2_rooms; v_right text; v_kind text; v_year int; v_wrong text[]; v_opts text[]; v_years int[];
begin
  select * into r from ft2_rooms where code = p_code and secret = p_secret for update;
  if not found then raise exception 'Nicht berechtigt'; end if;
  if r.status not in ('lobby','reveal') then raise exception 'Runde läuft bereits'; end if;
  if r.round >= r.total_rounds then raise exception 'Alle Runden gespielt'; end if;
  select titles[1] into v_right from ft_songs where id = p_song;
  if not found then raise exception 'Titel unbekannt'; end if;
  select kind, year into v_kind, v_year from ft_titles where name = v_right;
  select array_agg(name) into v_wrong from (
    select name from (
      select name, row_number() over (order by shown_at, random()) as platz, count(*) over () as anzahl
      from ft_titles where kind = v_kind and name <> v_right and name <> all(r.played)) k
    where platz <= greatest(3, anzahl / 2) order by random() limit 3) x;
  select array_agg(n order by random()) into v_opts from unnest(v_wrong || v_right) n;
  if (r.opts->>'jahr')::boolean and (r.round + 1) % 3 = 0 and v_year is not null then
    select array_agg(y order by y) into v_years from (
      select v_year as y union all
      (select v_year + 3 * k from generate_series(-5, 5) k where k <> 0 and v_year + 3 * k <= extract(year from now()) order by random() limit 3)) z;
  end if;
  update ft_titles set shown_at = clock_timestamp() where name = any(v_opts);
  update ft2_players set answer = null, secs = null, points = 0, base = 0, bonus = '{}', year_answer = null, hidden = null, popcorn = null, prost = '{}' where room_id = r.id;
  update ft2_rooms set status = 'playing', round = round + 1, started_at = now() + interval '3.5 seconds', song_id = p_song, options = v_opts, solution = v_right, years = v_years, played = played || v_right where id = r.id;
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_state(p_code text, p_player uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft2_rooms; v_open boolean; v_end boolean; v_secs int; t ft_titles;
begin
  select * into r from ft2_rooms where code = upper(trim(p_code));
  if not found then return null; end if;
  v_open := r.status in ('jahr','reveal','finished') and r.round > 0;
  v_end := r.status in ('reveal','finished') and r.round > 0;
  v_secs := ft2_secs(r);
  select * into t from ft_titles where name = r.solution;
  return json_build_object('code', r.code, 'status', r.status, 'round', r.round, 'total', r.total_rounds, 'duration', v_secs, 'opts', r.opts,
    'left', case when r.status in ('playing','jahr') then least(v_secs, greatest(0, v_secs - extract(epoch from now() - r.started_at))) end,
    'start', case when r.status = 'playing' then greatest(0, extract(epoch from r.started_at - now())) end,
    'blitz', ft2_blitz(r, r.round), 'finale', ft2_finale(r, r.round), 'nextBlitz', ft2_blitz(r, r.round + 1), 'nextFinale', ft2_finale(r, r.round + 1),
    'options', r.options, 'years', case when v_open then r.years end, 'kind', t.kind,
    'solution', case when v_open then r.solution end, 'year', case when v_end then t.year end,
    'song', case when v_open then (select json_build_object('title', s.title, 'artist', s.artist, 'titles', s.titles) from ft_songs s where s.id = r.song_id) end,
    'players', coalesce((select json_agg(json_build_object('name', p.name, 'avatar', p.avatar, 'team', p.team, 'prost', p.prost, 'score', p.score, 'streak', p.streak,
        'done', case when r.status = 'jahr' then p.year_answer is not null else p.answer is not null end,
        'answer', case when v_open or p.id = p_player then p.answer end,
        'yearAnswer', case when v_end or p.id = p_player then p.year_answer end,
        'points', case when v_end then p.points end, 'bonus', case when v_end then p.bonus end,
        'right', case when v_open then p.base > 0 end,
        'hits', p.hits, 'best', p.best_streak, 'fastest', p.fastest,
        'used', case when p.id = p_player then p.used end, 'hidden', case when p.id = p_player then p.hidden end,
        'popcorn', case when p.id = p_player then p.popcorn end, 'bet', case when p.id = p_player or v_end then p.bet_round end,
        'me', p.id is not distinct from p_player) order by p.score desc, p.created_at)
      from ft2_players p where p.room_id = r.id), '[]'::json));
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_team(p_player uuid, p_team text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update ft2_players p set team = p_team from ft2_rooms r where p.id = p_player and r.id = p.room_id and r.status = 'lobby' and (r.opts->>'teams')::boolean and p_team in ('rot','blau');
  if not found then raise exception 'Das Team lässt sich nur vor dem Start wechseln'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.ft2_year(p_player uuid, p_year integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft2_rooms;
begin
  select rm.* into r from ft2_rooms rm join ft2_players p on p.room_id = rm.id where p.id = p_player for share of rm;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  if r.status <> 'jahr' or extract(epoch from now() - r.started_at) > 11.5 then raise exception 'Zeit ist abgelaufen'; end if;
  if not (p_year = any(r.years)) then raise exception 'Ungültige Auswahl'; end if;
  update ft2_players set year_answer = p_year where id = p_player and year_answer is null;
  if not found then raise exception 'Du hast schon geantwortet'; end if;
end $function$;
