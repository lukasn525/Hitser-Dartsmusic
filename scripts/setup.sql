create table public.ft_titles (name text primary key);
create table public.ft_songs (id int primary key, title text not null, artist text not null, titles text[] not null);
create table public.ft_rooms (
  id uuid primary key default gen_random_uuid(), code text unique not null, secret uuid not null default gen_random_uuid(),
  status text not null default 'lobby' check (status in ('lobby','playing','reveal','finished')),
  round int not null default 0, total_rounds int not null, duration int not null,
  started_at timestamptz, song_id int references public.ft_songs(id), options text[], solution text,
  created_at timestamptz not null default now());
create table public.ft_players (
  id uuid primary key default gen_random_uuid(), room_id uuid not null references public.ft_rooms(id) on delete cascade,
  name text not null, score int not null default 0, answer text, points int not null default 0, created_at timestamptz not null default now());
create unique index ft_players_room_name on public.ft_players(room_id, lower(name));
alter table public.ft_titles enable row level security;
alter table public.ft_songs enable row level security;
alter table public.ft_rooms enable row level security;
alter table public.ft_players enable row level security;
revoke all on public.ft_titles, public.ft_songs, public.ft_rooms, public.ft_players from anon, authenticated;
alter table public.ft_titles add column kind text not null check (kind in ('film','serie'));

CREATE OR REPLACE FUNCTION public.ft_answer(p_player uuid, p_title text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft_rooms; v_left double precision;
begin
  select rm.* into r from ft_rooms rm join ft_players p on p.room_id = rm.id where p.id = p_player for share of rm;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  v_left := r.duration - extract(epoch from now() - r.started_at);
  if r.status <> 'playing' or v_left < -1.5 then raise exception 'Zeit ist abgelaufen'; end if;
  if not (p_title = any(r.options)) then raise exception 'Ungültige Auswahl'; end if;
  update ft_players set answer = p_title, points = case when p_title = r.solution then greatest(1, ceil(v_left))::int else 0 end
    where id = p_player and answer is null;
  if not found then raise exception 'Du hast schon geantwortet'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.ft_create(p_rounds integer, p_duration integer)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_code text; r ft_rooms;
begin
  delete from ft_rooms where created_at < now() - interval '2 days';
  loop
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random()*24)::int, 1), '') into v_code from generate_series(1,4);
    exit when not exists (select 1 from ft_rooms where code = v_code);
  end loop;
  insert into ft_rooms(code, total_rounds, duration) values (v_code, greatest(1, least(p_rounds, 40)), greatest(10, least(p_duration, 60))) returning * into r;
  return json_build_object('code', r.code, 'secret', r.secret);
end $function$;

CREATE OR REPLACE FUNCTION public.ft_finish(p_code text, p_secret uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update ft_rooms set status = 'finished' where code = p_code and secret = p_secret;
  if not found then raise exception 'Nicht berechtigt'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.ft_join(p_code text, p_name text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft_rooms; v_name text := left(trim(coalesce(p_name,'')), 20); v_id uuid;
begin
  if v_name = '' then raise exception 'Bitte einen Namen eingeben'; end if;
  select * into r from ft_rooms where code = upper(trim(p_code));
  if not found then raise exception 'Raum nicht gefunden'; end if;
  if r.status = 'finished' then raise exception 'Das Spiel ist schon vorbei'; end if;
  select id into v_id from ft_players where room_id = r.id and lower(name) = lower(v_name);
  if v_id is null then insert into ft_players(room_id, name) values (r.id, v_name) returning id into v_id; end if;
  return json_build_object('player', v_id, 'code', r.code, 'name', v_name);
end $function$;

CREATE OR REPLACE FUNCTION public.ft_reveal(p_code text, p_secret uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft_rooms;
begin
  select * into r from ft_rooms where code = p_code and secret = p_secret for update;
  if not found then raise exception 'Nicht berechtigt'; end if;
  if r.status <> 'playing' then return; end if;
  update ft_players set score = score + points where room_id = r.id;
  update ft_rooms set status = 'reveal' where id = r.id;
end $function$;

CREATE OR REPLACE FUNCTION public.ft_start(p_code text, p_secret uuid, p_song integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft_rooms; v_titles text[]; v_opts text[];
begin
  select * into r from ft_rooms where code = p_code and secret = p_secret for update;
  if not found then raise exception 'Nicht berechtigt'; end if;
  if r.status not in ('lobby','reveal') then raise exception 'Runde läuft bereits'; end if;
  if r.round >= r.total_rounds then raise exception 'Alle Runden gespielt'; end if;
  select titles into v_titles from ft_songs where id = p_song;
  if not found then raise exception 'Titel unbekannt'; end if;
  select array_agg(n order by random()) into v_opts from (
    select v_titles[1] as n union all
    (select name from ft_titles where name <> all(v_titles) and kind = (select kind from ft_titles where name = v_titles[1]) order by random() limit 3)) x;
  update ft_players set answer = null, points = 0 where room_id = r.id;
  update ft_rooms set status = 'playing', round = round + 1, started_at = now(), song_id = p_song, options = v_opts, solution = v_titles[1] where id = r.id;
end $function$;

CREATE OR REPLACE FUNCTION public.ft_state(p_code text, p_player uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft_rooms; v_open boolean;
begin
  select * into r from ft_rooms where code = upper(trim(p_code));
  if not found then return null; end if;
  v_open := r.status in ('reveal','finished');
  return json_build_object('code', r.code, 'status', r.status, 'round', r.round, 'total', r.total_rounds, 'duration', r.duration,
    'left', case when r.status = 'playing' then greatest(0, r.duration - extract(epoch from now() - r.started_at)) end,
    'options', r.options,
    'solution', case when v_open then r.solution end,
    'song', case when v_open then (select json_build_object('title', s.title, 'artist', s.artist, 'titles', s.titles) from ft_songs s where s.id = r.song_id) end,
    'players', coalesce((select json_agg(json_build_object('name', p.name, 'score', p.score, 'done', p.answer is not null,
        'answer', case when v_open or p.id = p_player then p.answer end,
        'points', case when v_open then p.points end, 'me', p.id is not distinct from p_player) order by p.score desc, p.created_at)
      from ft_players p where p.room_id = r.id), '[]'::json));
end $function$;

insert into public.ft_titles(name, kind) values
('Star Wars', 'film'),
('Indiana Jones', 'film'),
('Der weiße Hai', 'film'),
('Jurassic Park', 'film'),
('Harry Potter', 'film'),
('E.T. – Der Außerirdische', 'film'),
('Superman', 'film'),
('Fluch der Karibik', 'film'),
('James Bond', 'film'),
('Mission: Impossible', 'film'),
('Rocky', 'film'),
('Ghostbusters', 'film'),
('Zurück in die Zukunft', 'film'),
('Titanic', 'film'),
('Dirty Dancing', 'film'),
('Top Gun', 'film'),
('Beverly Hills Cop', 'film'),
('Pulp Fiction', 'film'),
('Spiel mir das Lied vom Tod', 'film'),
('Zwei glorreiche Halunken', 'film'),
('Der Pate', 'film'),
('Forrest Gump', 'film'),
('Gladiator', 'film'),
('Der Herr der Ringe', 'film'),
('Der König der Löwen', 'film'),
('Bodyguard', 'film'),
('Ziemlich beste Freunde', 'film'),
('Die fabelhafte Welt der Amélie', 'film'),
('Interstellar', 'film'),
('Inception', 'film'),
('The Avengers', 'film'),
('Grease', 'film'),
('Men in Black', 'film'),
('8 Mile', 'film'),
('Flashdance', 'film'),
('Halloween', 'film'),
('Der rosarote Panther', 'film'),
('Saturday Night Fever', 'film'),
('Das Boot', 'film'),
('Winnetou', 'film'),
('Zwei wie Pech und Schwefel', 'film'),
('Drei Haselnüsse für Aschenbrödel', 'film'),
('Armageddon', 'film'),
('Toy Story', 'film'),
('Die Eiskönigin', 'film'),
('Game of Thrones', 'serie'),
('Friends', 'serie'),
('The Big Bang Theory', 'serie'),
('How I Met Your Mother', 'serie'),
('Scrubs', 'serie'),
('Die Simpsons', 'serie'),
('Stranger Things', 'serie'),
('Breaking Bad', 'serie'),
('Haus des Geldes', 'serie'),
('The Walking Dead', 'serie'),
('Akte X', 'serie'),
('Knight Rider', 'serie'),
('Das A-Team', 'serie'),
('MacGyver', 'serie'),
('Baywatch', 'serie'),
('Magnum', 'serie'),
('Miami Vice', 'serie'),
('Der Prinz von Bel-Air', 'serie'),
('Eine schrecklich nette Familie', 'serie'),
('Tatort', 'serie'),
('Das Traumschiff', 'serie'),
('Die Biene Maja', 'serie'),
('Heidi', 'serie'),
('Wickie und die starken Männer', 'serie'),
('Pippi Langstrumpf', 'serie'),
('SpongeBob Schwammkopf', 'serie'),
('Die Sendung mit der Maus', 'serie'),
('Captain Future', 'serie'),
('Peaky Blinders', 'serie'),
('Malcolm mittendrin', 'serie'),
('O.C., California', 'serie'),
('Vikings', 'serie'),
('Narcos', 'serie'),
('Dexter', 'serie'),
('Raumschiff Enterprise', 'serie'),
('Succession', 'serie'),
('Die Sopranos', 'serie'),
('Dawson''s Creek', 'serie'),
('Dr. House', 'serie'),
('CSI: Vegas', 'serie'),
('CSI: Miami', 'serie'),
('Squid Game', 'serie'),
('Dallas', 'serie'),
('Bonanza', 'serie'),
('Pokémon', 'serie');
insert into public.ft_songs(id, titles, title, artist) values
(1, array['Star Wars'], 'Main Title', 'John Williams'),
(2, array['Indiana Jones'], 'Raiders March', 'John Williams'),
(3, array['Der weiße Hai'], 'Main Title (Theme from Jaws)', 'John Williams'),
(4, array['Jurassic Park'], 'Theme from Jurassic Park', 'John Williams'),
(5, array['Harry Potter'], 'Hedwig''s Theme', 'John Williams'),
(6, array['E.T. – Der Außerirdische'], 'Flying Theme', 'John Williams'),
(7, array['Superman'], 'Superman March', 'John Williams'),
(8, array['Fluch der Karibik'], 'He''s a Pirate', 'Klaus Badelt'),
(9, array['James Bond'], 'James Bond Theme', 'John Barry'),
(10, array['Mission: Impossible'], 'Theme from Mission: Impossible', 'Lalo Schifrin'),
(11, array['Rocky'], 'Gonna Fly Now', 'Bill Conti'),
(12, array['Ghostbusters'], 'Ghostbusters', 'Ray Parker Jr.'),
(13, array['Zurück in die Zukunft'], 'Back to the Future', 'Alan Silvestri'),
(14, array['Titanic'], 'My Heart Will Go On', 'Céline Dion'),
(15, array['Dirty Dancing'], '(I''ve Had) The Time of My Life', 'Bill Medley & Jennifer Warnes'),
(16, array['Top Gun'], 'Danger Zone', 'Kenny Loggins'),
(17, array['Beverly Hills Cop'], 'Axel F', 'Harold Faltermeyer'),
(18, array['Pulp Fiction'], 'Misirlou', 'Dick Dale'),
(19, array['Spiel mir das Lied vom Tod'], 'Man with a Harmonica', 'Ennio Morricone'),
(20, array['Zwei glorreiche Halunken'], 'The Good, the Bad and the Ugly', 'Ennio Morricone'),
(21, array['Der Pate'], 'Love Theme from The Godfather', 'Nino Rota'),
(22, array['Forrest Gump'], 'Forrest Gump Suite', 'Alan Silvestri'),
(23, array['Gladiator'], 'Now We Are Free', 'Hans Zimmer & Lisa Gerrard'),
(24, array['Der Herr der Ringe'], 'Concerning Hobbits', 'Howard Shore'),
(25, array['Der König der Löwen'], 'Circle of Life', 'Carmen Twillie & Lebo M.'),
(26, array['Bodyguard'], 'I Will Always Love You', 'Whitney Houston'),
(27, array['Ziemlich beste Freunde'], 'Una mattina', 'Ludovico Einaudi'),
(28, array['Die fabelhafte Welt der Amélie'], 'Comptine d''un autre été', 'Yann Tiersen'),
(29, array['Interstellar'], 'Cornfield Chase', 'Hans Zimmer'),
(30, array['Inception'], 'Time', 'Hans Zimmer'),
(31, array['The Avengers'], 'The Avengers', 'Alan Silvestri'),
(32, array['Grease'], 'You''re the One That I Want', 'John Travolta & Olivia Newton-John'),
(33, array['Men in Black'], 'Men in Black', 'Will Smith'),
(34, array['8 Mile'], 'Lose Yourself', 'Eminem'),
(35, array['Flashdance'], 'Flashdance … What a Feeling', 'Irene Cara'),
(36, array['Halloween'], 'Halloween Theme', 'John Carpenter'),
(37, array['Der rosarote Panther'], 'The Pink Panther Theme', 'Henry Mancini'),
(38, array['Saturday Night Fever'], 'Stayin'' Alive', 'Bee Gees'),
(39, array['Das Boot'], 'Das Boot', 'Klaus Doldinger'),
(40, array['Winnetou'], 'Winnetou-Melodie', 'Martin Böttcher'),
(41, array['Zwei wie Pech und Schwefel'], 'Dune Buggy', 'Oliver Onions'),
(42, array['Drei Haselnüsse für Aschenbrödel'], 'Titelmelodie', 'Karel Svoboda'),
(43, array['Armageddon'], 'I Don''t Want to Miss a Thing', 'Aerosmith'),
(44, array['Toy Story'], 'You''ve Got a Friend in Me', 'Randy Newman'),
(45, array['Die Eiskönigin'], 'Let It Go', 'Idina Menzel'),
(46, array['Game of Thrones'], 'Main Title', 'Ramin Djawadi'),
(47, array['Friends'], 'I''ll Be There for You', 'The Rembrandts'),
(48, array['The Big Bang Theory'], 'Big Bang Theory Theme', 'Barenaked Ladies'),
(49, array['How I Met Your Mother'], 'Hey Beautiful', 'The Solids'),
(50, array['Scrubs'], 'Superman', 'Lazlo Bane'),
(51, array['Die Simpsons'], 'The Simpsons Theme', 'Danny Elfman'),
(52, array['Stranger Things'], 'Stranger Things', 'Kyle Dixon & Michael Stein'),
(53, array['Breaking Bad'], 'Breaking Bad Main Title Theme', 'Dave Porter'),
(54, array['Haus des Geldes'], 'My Life Is Going On', 'Cecilia Krull'),
(55, array['The Walking Dead'], 'The Walking Dead Theme', 'Bear McCreary'),
(56, array['Akte X'], 'The X-Files Theme', 'Mark Snow'),
(57, array['Knight Rider'], 'Knight Rider Theme', 'Stu Phillips'),
(58, array['Das A-Team'], 'The A-Team Theme', 'Mike Post & Pete Carpenter'),
(59, array['MacGyver'], 'MacGyver Theme', 'Randy Edelman'),
(60, array['Baywatch'], 'I''m Always Here', 'Jimi Jamison'),
(61, array['Magnum'], 'Theme from Magnum P.I.', 'Mike Post'),
(62, array['Miami Vice'], 'Miami Vice Theme', 'Jan Hammer'),
(63, array['Der Prinz von Bel-Air'], 'The Fresh Prince of Bel-Air', 'DJ Jazzy Jeff & The Fresh Prince'),
(64, array['Eine schrecklich nette Familie'], 'Love and Marriage', 'Frank Sinatra'),
(65, array['Tatort'], 'Tatort-Titelmusik', 'Klaus Doldinger'),
(66, array['Das Traumschiff'], 'Das Traumschiff', 'James Last'),
(67, array['Die Biene Maja'], 'Die Biene Maja', 'Karel Gott'),
(68, array['Heidi'], 'Heidi', 'Gitti & Erica'),
(69, array['Wickie und die starken Männer'], 'Hey, hey, Wickie', 'Titelsong'),
(70, array['Pippi Langstrumpf'], 'Hey, Pippi Langstrumpf', 'Titelsong'),
(71, array['SpongeBob Schwammkopf'], 'SpongeBob Titelsong', 'Titelsong'),
(72, array['Die Sendung mit der Maus'], 'Titelmelodie', 'Hans Posegga'),
(73, array['Captain Future'], 'Captain Future', 'Christian Bruhn'),
(74, array['Peaky Blinders'], 'Red Right Hand', 'Nick Cave & The Bad Seeds'),
(75, array['Malcolm mittendrin'], 'Boss of Me', 'They Might Be Giants'),
(76, array['O.C., California'], 'California', 'Phantom Planet'),
(77, array['Vikings'], 'If I Had a Heart', 'Fever Ray'),
(78, array['Narcos'], 'Tuyo', 'Rodrigo Amarante'),
(79, array['Dexter'], 'Dexter Main Title', 'Rolfe Kent'),
(80, array['Raumschiff Enterprise'], 'Star Trek Theme', 'Alexander Courage'),
(81, array['Succession'], 'Succession (Main Title Theme)', 'Nicholas Britell'),
(82, array['Die Sopranos'], 'Woke Up This Morning', 'Alabama 3'),
(83, array['Dawson''s Creek'], 'I Don''t Want to Wait', 'Paula Cole'),
(84, array['Dr. House'], 'Teardrop', 'Massive Attack'),
(85, array['CSI: Vegas'], 'Who Are You', 'The Who'),
(86, array['CSI: Miami'], 'Won''t Get Fooled Again', 'The Who'),
(87, array['Squid Game'], 'Way Back Then', 'Jung Jae-il'),
(88, array['Dallas'], 'Dallas Theme', 'Jerrold Immel'),
(89, array['Bonanza'], 'Bonanza', 'Titelmelodie'),
(90, array['Pokémon'], 'Pokémon Theme', 'Jason Paige');
