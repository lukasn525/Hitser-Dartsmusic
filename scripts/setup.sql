create table public.th_clubs (name text primary key);
create table public.th_songs (id int primary key, title text not null, artist text not null, clubs text[] not null);
create table public.th_rooms (
  id uuid primary key default gen_random_uuid(), code text unique not null, secret uuid not null default gen_random_uuid(),
  status text not null default 'lobby' check (status in ('lobby','playing','reveal','finished')),
  round int not null default 0, total_rounds int not null, duration int not null,
  started_at timestamptz, song_id int references public.th_songs(id), options text[], solution text,
  created_at timestamptz not null default now());
create table public.th_players (
  id uuid primary key default gen_random_uuid(), room_id uuid not null references public.th_rooms(id) on delete cascade,
  name text not null, score int not null default 0, answer text, points int not null default 0, created_at timestamptz not null default now());
create unique index th_players_room_name on public.th_players(room_id, lower(name));
alter table public.th_clubs enable row level security;
alter table public.th_songs enable row level security;
alter table public.th_rooms enable row level security;
alter table public.th_players enable row level security;
revoke all on public.th_clubs, public.th_songs, public.th_rooms, public.th_players from anon, authenticated;

create function public.th_create(p_rounds int, p_duration int) returns json language plpgsql security definer set search_path = public as $$
declare v_code text; r th_rooms;
begin
  delete from th_rooms where created_at < now() - interval '2 days';
  loop
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random()*24)::int, 1), '') into v_code from generate_series(1,4);
    exit when not exists (select 1 from th_rooms where code = v_code);
  end loop;
  insert into th_rooms(code, total_rounds, duration) values (v_code, greatest(1, least(p_rounds, 40)), greatest(10, least(p_duration, 60))) returning * into r;
  return json_build_object('code', r.code, 'secret', r.secret);
end $$;

create function public.th_join(p_code text, p_name text) returns json language plpgsql security definer set search_path = public as $$
declare r th_rooms; v_name text := left(trim(coalesce(p_name,'')), 20); v_id uuid;
begin
  if v_name = '' then raise exception 'Bitte einen Namen eingeben'; end if;
  select * into r from th_rooms where code = upper(trim(p_code));
  if not found then raise exception 'Raum nicht gefunden'; end if;
  if r.status = 'finished' then raise exception 'Das Spiel ist schon vorbei'; end if;
  select id into v_id from th_players where room_id = r.id and lower(name) = lower(v_name);
  if v_id is null then insert into th_players(room_id, name) values (r.id, v_name) returning id into v_id; end if;
  return json_build_object('player', v_id, 'code', r.code, 'name', v_name);
end $$;

create function public.th_state(p_code text, p_player uuid default null) returns json language plpgsql stable security definer set search_path = public as $$
declare r th_rooms; v_open boolean;
begin
  select * into r from th_rooms where code = upper(trim(p_code));
  if not found then return null; end if;
  v_open := r.status in ('reveal','finished');
  return json_build_object('code', r.code, 'status', r.status, 'round', r.round, 'total', r.total_rounds, 'duration', r.duration,
    'left', case when r.status = 'playing' then greatest(0, r.duration - extract(epoch from now() - r.started_at)) end,
    'options', r.options,
    'solution', case when v_open then r.solution end,
    'song', case when v_open then (select json_build_object('title', s.title, 'artist', s.artist, 'clubs', s.clubs) from th_songs s where s.id = r.song_id) end,
    'players', coalesce((select json_agg(json_build_object('name', p.name, 'score', p.score, 'done', p.answer is not null,
        'answer', case when v_open or p.id = p_player then p.answer end,
        'points', case when v_open then p.points end, 'me', p.id is not distinct from p_player) order by p.score desc, p.created_at)
      from th_players p where p.room_id = r.id), '[]'::json));
end $$;

create function public.th_start(p_code text, p_secret uuid, p_song int) returns void language plpgsql security definer set search_path = public as $$
declare r th_rooms; v_clubs text[]; v_right text; v_opts text[];
begin
  select * into r from th_rooms where code = p_code and secret = p_secret for update;
  if not found then raise exception 'Nicht berechtigt'; end if;
  if r.status not in ('lobby','reveal') then raise exception 'Runde läuft bereits'; end if;
  if r.round >= r.total_rounds then raise exception 'Alle Runden gespielt'; end if;
  select clubs into v_clubs from th_songs where id = p_song;
  if not found then raise exception 'Hymne unbekannt'; end if;
  v_right := v_clubs[1 + floor(random()*array_length(v_clubs,1))::int];
  select array_agg(n order by random()) into v_opts from (
    select v_right as n union all (select name from th_clubs where name <> all(v_clubs) order by random() limit 3)) x;
  update th_players set answer = null, points = 0 where room_id = r.id;
  update th_rooms set status = 'playing', round = round + 1, started_at = now(), song_id = p_song, options = v_opts, solution = v_right where id = r.id;
end $$;

create function public.th_answer(p_player uuid, p_club text) returns void language plpgsql security definer set search_path = public as $$
declare r th_rooms; v_left double precision;
begin
  select rm.* into r from th_rooms rm join th_players p on p.room_id = rm.id where p.id = p_player for share of rm;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  v_left := r.duration - extract(epoch from now() - r.started_at);
  if r.status <> 'playing' or v_left < -1.5 then raise exception 'Zeit ist abgelaufen'; end if;
  if not (p_club = any(r.options)) then raise exception 'Ungültige Auswahl'; end if;
  update th_players set answer = p_club, points = case when p_club = r.solution then greatest(1, ceil(v_left))::int else 0 end
    where id = p_player and answer is null;
  if not found then raise exception 'Du hast schon geantwortet'; end if;
end $$;

create function public.th_reveal(p_code text, p_secret uuid) returns void language plpgsql security definer set search_path = public as $$
declare r th_rooms;
begin
  select * into r from th_rooms where code = p_code and secret = p_secret for update;
  if not found then raise exception 'Nicht berechtigt'; end if;
  if r.status <> 'playing' then return; end if;
  update th_players set score = score + points where room_id = r.id;
  update th_rooms set status = 'reveal' where id = r.id;
end $$;

create function public.th_finish(p_code text, p_secret uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update th_rooms set status = 'finished' where code = p_code and secret = p_secret;
  if not found then raise exception 'Nicht berechtigt'; end if;
end $$;

insert into public.th_clubs(name) select unnest(array['FC Bayern München','Borussia Dortmund','Bayer 04 Leverkusen','Eintracht Frankfurt','SC Freiburg','1. FSV Mainz 05','RB Leipzig','Werder Bremen','VfB Stuttgart','Borussia Mönchengladbach','FC Augsburg','TSG Hoffenheim','1. FC Köln','Hamburger SV','FC Schalke 04','SV Elversberg','SC Paderborn 07','Hertha BSC','1. FC Magdeburg','VfL Wolfsburg','1. FC Nürnberg','1. FC Kaiserslautern','VfL Bochum','Dynamo Dresden','1. FC Heidenheim','Hannover 96','Arminia Bielefeld','FC St. Pauli','SV Darmstadt 98','Eintracht Braunschweig','Holstein Kiel','Energie Cottbus','VfL Osnabrück','Greuther Fürth','Karlsruher SC']);
insert into public.th_songs(id,title,artist,clubs) values
(1,'Can Can','Jacques Offenbach',array['FC Bayern München','VfL Bochum','Arminia Bielefeld']),
(2,'Olé, jetzt kommt der BVB','Pur Harmony',array['Borussia Dortmund']),
(3,'Around the World','ATC',array['Bayer 04 Leverkusen']),
(4,'Leichte Kavallerie','Franz von Suppé',array['Eintracht Frankfurt']),
(5,'I Will Survive','Hermes House Band',array['SC Freiburg']),
(6,'Narrhallamarsch','Mainzer Fastnacht',array['1. FSV Mainz 05']),
(7,'Freed from Desire','Gala',array['RB Leipzig','SV Elversberg','Hannover 96']),
(8,'I''m Gonna Be (500 Miles)','The Proclaimers',array['Werder Bremen']),
(9,'Bro Hymn','Pennywise',array['VfB Stuttgart']),
(10,'Maria (I Like It Loud)','Scooter',array['Borussia Mönchengladbach','1. FC Heidenheim']),
(11,'Eine Insel mit zwei Bergen','Augsburger Puppenkiste',array['FC Augsburg']),
(12,'Sieben Tage lang','Bots',array['TSG Hoffenheim']),
(13,'Denn wenn et Trömmelche jeht','Räuber',array['1. FC Köln']),
(14,'Always Hamburg / One (Always Hardcore)','Scooter',array['Hamburger SV']),
(15,'Blau und weiß ein Leben lang','Schalke-Fangesang',array['FC Schalke 04']),
(16,'Hermann Löns, die Heide brennt','Scheunenrocker',array['SC Paderborn 07']),
(17,'Hertha Lied (Hertha ei ei ei ei)','Ete & Die Fans',array['Hertha BSC']),
(18,'Rama Lama Ding Dong','Rocky Sharpe & The Replays',array['VfL Wolfsburg']),
(19,'Sex on Fire','Kings of Leon',array['1. FC Nürnberg']),
(20,'Olé Olé Olé SGD','Dolly D',array['Dynamo Dresden']),
(21,'Song 2','Blur',array['FC St. Pauli']),
(22,'Die Sonne scheint','Alberto Colucci',array['SV Darmstadt 98']),
(23,'Come On, Come On','Sweety Glitter & The Sweethearts',array['Eintracht Braunschweig']),
(24,'Nellie the Elephant','Toy Dolls',array['Holstein Kiel']),
(25,'Energie Olé','Achim Mentzel',array['Energie Cottbus']),
(26,'Kleeblatthymne','Travelling Playmates',array['Greuther Fürth']),
(27,'Carmen – Ouvertüre','Georges Bizet',array['Karlsruher SC']);
