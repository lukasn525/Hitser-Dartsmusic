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

alter table public.ft_players add column avatar text not null default '🎬', add column secs numeric, add column streak int not null default 0,
  add column best_streak int not null default 0, add column hits int not null default 0, add column fastest numeric;

alter table public.ft_titles add column shown_at timestamptz not null default '-infinity';
alter table public.ft_rooms add column played text[] not null default '{}';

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
  update ft_players set answer = p_title, secs = round((r.duration - v_left)::numeric, 1),
      points = case when p_title = r.solution then greatest(1, ceil(v_left))::int else 0 end
    where id = p_player and answer is null;
  if not found then raise exception 'Du hast schon geantwortet'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.ft_avatar(p_player uuid, p_avatar text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_avatar <> all(array['🍿','🎬','👽','🦖','🧙','🕵️','🦸','🧛','🤖','🦈','🚀','👑']) then raise exception 'Unbekannte Figur'; end if;
  update ft_players set avatar = p_avatar where id = p_player;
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
  update ft_players set score = score + points,
      hits = hits + case when points > 0 then 1 else 0 end,
      streak = case when points > 0 then streak + 1 else 0 end,
      best_streak = greatest(best_streak, case when points > 0 then streak + 1 else 0 end),
      fastest = case when points > 0 then least(fastest, secs) else fastest end
    where room_id = r.id;
  update ft_rooms set status = 'reveal' where id = r.id;
end $function$;

CREATE OR REPLACE FUNCTION public.ft_start(p_code text, p_secret uuid, p_song integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r ft_rooms; v_right text; v_kind text; v_wrong text[]; v_opts text[];
begin
  select * into r from ft_rooms where code = p_code and secret = p_secret for update;
  if not found then raise exception 'Nicht berechtigt'; end if;
  if r.status not in ('lobby','reveal') then raise exception 'Runde läuft bereits'; end if;
  if r.round >= r.total_rounds then raise exception 'Alle Runden gespielt'; end if;
  select titles[1] into v_right from ft_songs where id = p_song;
  if not found then raise exception 'Titel unbekannt'; end if;
  select kind into v_kind from ft_titles where name = v_right;
  select array_agg(name) into v_wrong from (
    select name from (
      select name, row_number() over (order by shown_at, random()) as platz, count(*) over () as anzahl
      from ft_titles where kind = v_kind and name <> v_right and name <> all(r.played)) k
    where platz <= greatest(3, anzahl / 2) order by random() limit 3) x;
  select array_agg(n order by random()) into v_opts from unnest(v_wrong || v_right) n;
  update ft_titles set shown_at = clock_timestamp() where name = any(v_opts);
  update ft_players set answer = null, points = 0 where room_id = r.id;
  update ft_rooms set status = 'playing', round = round + 1, started_at = now(), song_id = p_song, options = v_opts, solution = v_right, played = played || v_right where id = r.id;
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
    'players', coalesce((select json_agg(json_build_object('name', p.name, 'avatar', p.avatar, 'score', p.score, 'streak', p.streak, 'done', p.answer is not null,
        'answer', case when v_open or p.id = p_player then p.answer end,
        'points', case when v_open then p.points end,
        'hits', p.hits, 'best', p.best_streak, 'fastest', p.fastest,
        'me', p.id is not distinct from p_player) order by p.score desc, p.created_at)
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
('Pokémon', 'serie'),
('Doctor Who', 'serie'),
('Sherlock', 'serie'),
('Downton Abbey', 'serie'),
('The Crown', 'serie'),
('Westworld', 'serie'),
('House of Cards', 'serie'),
('Prison Break', 'serie'),
('Twin Peaks', 'serie'),
('True Detective', 'serie'),
('True Blood', 'serie'),
('The Wire', 'serie'),
('Better Call Saul', 'serie'),
('Mad Men', 'serie'),
('Boardwalk Empire', 'serie'),
('Suits', 'serie'),
('Gilmore Girls', 'serie'),
('Grey''s Anatomy', 'serie'),
('Sex and the City', 'serie'),
('Desperate Housewives', 'serie'),
('Smallville', 'serie'),
('Charmed', 'serie'),
('Buffy – Im Bann der Dämonen', 'serie'),
('One Tree Hill', 'serie'),
('Veronica Mars', 'serie'),
('Orange Is the New Black', 'serie'),
('Roswell', 'serie'),
('Ally McBeal', 'serie'),
('Golden Girls', 'serie'),
('Cheers', 'serie'),
('Full House', 'serie'),
('Unsere kleine Farm', 'serie'),
('Hawaii Fünf-Null', 'serie'),
('Drei Engel für Charlie', 'serie'),
('Batman', 'serie'),
('Die Addams Family', 'serie'),
('Ein Colt für alle Fälle', 'serie'),
('Ein Duke kommt selten allein', 'serie'),
('Airwolf', 'serie'),
('Mord ist ihr Hobby', 'serie'),
('Die Zwei', 'serie'),
('The Mandalorian', 'serie'),
('The Witcher', 'serie'),
('Wednesday', 'serie'),
('The White Lotus', 'serie'),
('Ted Lasso', 'serie'),
('Dark', 'serie'),
('Babylon Berlin', 'serie'),
('The Last of Us', 'serie'),
('Outlander', 'serie'),
('Pretty Little Liars', 'serie'),
('Hannah Montana', 'serie'),
('iCarly', 'serie'),
('Drake & Josh', 'serie'),
('Victorious', 'serie'),
('Futurama', 'serie'),
('Die Schlümpfe', 'serie'),
('Attack on Titan', 'serie'),
('Digimon', 'serie'),
('Dragon Ball Z', 'serie'),
('Sesamstraße', 'serie'),
('Unser Sandmännchen', 'serie'),
('Derrick', 'serie'),
('Raumpatrouille Orion', 'serie'),
('Anna', 'serie'),
('Meister Eder und sein Pumuckl', 'serie'),
('Benjamin Blümchen', 'serie'),
('Bibi Blocksberg', 'serie'),
('Bibi & Tina', 'serie'),
('Bob der Baumeister', 'serie'),
('Nils Holgersson', 'serie'),
('Die Gummibärenbande', 'serie'),
('DuckTales', 'serie'),
('Paw Patrol', 'serie'),
('Psycho', 'film'),
('Der Exorzist', 'film'),
('Die Reifeprüfung', 'film'),
('Die unendliche Geschichte', 'film'),
('Pretty Woman', 'film'),
('Ghost – Nachricht von Sam', 'film'),
('Breakfast Club', 'film'),
('Rocky III', 'film'),
('Footloose', 'film'),
('Robin Hood – König der Diebe', 'film'),
('Matrix', 'film'),
('Trainspotting', 'film'),
('Blues Brothers', 'film'),
('Fast & Furious 7', 'film'),
('Guardians of the Galaxy', 'film'),
('Shrek', 'film'),
('Vaiana', 'film'),
('La La Land', 'film'),
('A Star Is Born', 'film'),
('Barbie', 'film'),
('2001: Odyssee im Weltraum', 'film'),
('Apocalypse Now', 'film'),
('Kill Bill', 'film'),
('Terminator 2', 'film'),
('Twilight', 'film'),
('Notting Hill', 'film'),
('Philadelphia', 'film'),
('Dangerous Minds', 'film'),
('Jenseits von Afrika', 'film'),
('Der mit dem Wolf tanzt', 'film'),
('Schindlers Liste', 'film'),
('Vom Winde verweht', 'film'),
('Die glorreichen Sieben', 'film'),
('Doktor Schiwago', 'film'),
('Frühstück bei Tiffany', 'film'),
('Sister Act', 'film'),
('Chihiros Reise ins Zauberland', 'film'),
('Hangover', 'film');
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
(69, array['Wickie und die starken Männer'], 'Hey, hey, Wickie', 'Madsen'),
(70, array['Pippi Langstrumpf'], 'Hey, Pippi Langstrumpf', 'Pippi Langstrumpf'),
(71, array['SpongeBob Schwammkopf'], 'SpongeBob Titelsong', 'Janina'),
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
(89, array['Bonanza'], 'Bonanza', 'David Rose''s Orchestra'),
(90, array['Pokémon'], 'Pokémon Theme', 'Jason Paige'),
(91, array['Doctor Who'], 'Doctor Who Theme', 'Ron Grainer'),
(92, array['Sherlock'], 'Sherlock-Titelmusik', 'David Arnold & Michael Price'),
(93, array['Downton Abbey'], 'Downton Abbey – The Suite', 'John Lunn'),
(94, array['The Crown'], 'The Crown Main Title', 'Hans Zimmer'),
(95, array['Westworld'], 'Westworld Main Title', 'Ramin Djawadi'),
(96, array['House of Cards'], 'House of Cards Main Title', 'Jeff Beal'),
(97, array['Prison Break'], 'Prison Break Theme', 'Ramin Djawadi'),
(98, array['Twin Peaks'], 'Twin Peaks Theme', 'Angelo Badalamenti'),
(99, array['True Detective'], 'Far from Any Road', 'The Handsome Family'),
(100, array['True Blood'], 'Bad Things', 'Jace Everett'),
(101, array['The Wire'], 'Way Down in the Hole', 'The Blind Boys of Alabama'),
(102, array['Better Call Saul'], 'Better Call Saul Main Title', 'Little Barrie'),
(103, array['Mad Men'], 'A Beautiful Mine', 'RJD2'),
(104, array['Boardwalk Empire'], 'Straight Up and Down', 'The Brian Jonestown Massacre'),
(105, array['Suits'], 'Greenback Boogie', 'Ima Robot'),
(106, array['Gilmore Girls'], 'Where You Lead', 'Carole King'),
(107, array['Grey''s Anatomy'], 'Cosy in the Rocket', 'Psapp'),
(108, array['Sex and the City'], 'Sex and the City Theme', 'Brass Band Willebroek & Frans Violet'),
(109, array['Desperate Housewives'], 'Desperate Housewives Theme', 'Danny Elfman'),
(110, array['Smallville'], 'Save Me', 'Remy Zero'),
(111, array['Charmed'], 'How Soon Is Now?', 'Love Spit Love'),
(112, array['Buffy – Im Bann der Dämonen'], 'Buffy the Vampire Slayer Theme', 'The Evolved'),
(113, array['One Tree Hill'], 'I Don''t Want to Be', 'Gavin DeGraw'),
(114, array['Veronica Mars'], 'We Used to Be Friends', 'The Dandy Warhols'),
(115, array['Orange Is the New Black'], 'You''ve Got Time', 'Regina Spektor'),
(116, array['Roswell'], 'Here with Me', 'Dido'),
(117, array['Ally McBeal'], 'Searchin'' My Soul', 'Vonda Shepard'),
(118, array['Golden Girls'], 'Thank You for Being a Friend', 'Andrew Gold'),
(119, array['Cheers'], 'Where Everybody Knows Your Name', 'Gary Portnoy'),
(120, array['Full House'], 'Everywhere You Look', 'Carly Rae Jepsen'),
(121, array['Unsere kleine Farm'], 'Little House on the Prairie', 'David Rose Project Orchestra'),
(122, array['Hawaii Fünf-Null'], 'Hawaii Five-O', 'The Ventures'),
(123, array['Drei Engel für Charlie'], 'Charlie''s Angels Theme', 'Television''s Greatest Hits Band'),
(124, array['Batman'], 'Batman Theme', 'Neal Hefti'),
(125, array['Die Addams Family'], 'The Addams Family Theme', 'Vic Mizzy'),
(126, array['Ein Colt für alle Fälle'], 'The Unknown Stuntman', 'Blake Shelton'),
(127, array['Ein Duke kommt selten allein'], 'Good Ol'' Boys', 'Waylon Jennings'),
(128, array['Airwolf'], 'Airwolf Theme', 'Ten on Gen'),
(129, array['Mord ist ihr Hobby'], 'Murder, She Wrote Theme', 'Rumon Gamba & BBC Concert Orchestra'),
(130, array['Die Zwei'], 'The Persuaders!', 'John Barry'),
(131, array['The Mandalorian'], 'The Mandalorian', 'Ludwig Göransson'),
(132, array['The Witcher'], 'Toss a Coin to Your Witcher', 'Joey Batey'),
(133, array['Wednesday'], 'Goo Goo Muck', 'The Cramps'),
(134, array['The White Lotus'], 'Aloha!', 'Cristobal Tapia de Veer'),
(135, array['Ted Lasso'], 'Ted Lasso Theme', 'Marcus Mumford & Tom Howe'),
(136, array['Dark'], 'Goodbye', 'Apparat'),
(137, array['Babylon Berlin'], 'Zu Asche, zu Staub', 'Severija'),
(138, array['The Last of Us'], 'The Last of Us', 'Gustavo Santaolalla'),
(139, array['Outlander'], 'The Skye Boat Song', 'Bear McCreary & Raya Yarbrough'),
(140, array['Pretty Little Liars'], 'Secret', 'The Pierces'),
(141, array['Hannah Montana'], 'The Best of Both Worlds', 'Hannah Montana'),
(142, array['iCarly'], 'Leave It All to Me', 'Miranda Cosgrove'),
(143, array['Drake & Josh'], 'Found a Way', 'Drake Bell'),
(144, array['Victorious'], 'Make It Shine', 'Victoria Justice'),
(146, array['Futurama'], 'Futurama Theme', 'Christopher Tyng'),
(148, array['Die Schlümpfe'], 'Das Lied der Schlümpfe', 'Vader Abraham'),
(149, array['Attack on Titan'], 'Guren no Yumiya', 'Linked Horizon'),
(150, array['Digimon'], 'Leb deinen Traum', 'Anime Allstars'),
(151, array['Dragon Ball Z'], 'Cha-La Head-Cha-La', 'Hironobu Kageyama'),
(153, array['Sesamstraße'], 'Der, die, das', 'Soundtrack & Theme Orchestra'),
(154, array['Unser Sandmännchen'], 'Sandmann, lieber Sandmann', 'Unser Sandmännchen'),
(156, array['Derrick'], 'Derrick-Titelmusik', 'Les Humphries'),
(157, array['Raumpatrouille Orion'], 'Raumpatrouille', 'Peter Thomas'),
(159, array['Anna'], 'My Love Is a Tango', 'Guillermo Marchena'),
(160, array['Meister Eder und sein Pumuckl'], 'Hurra, hurra, der Pumuckl', 'Pumuckl'),
(161, array['Benjamin Blümchen'], 'Benjamin Blümchen Titelsong', 'Benjamin Blümchen'),
(162, array['Bibi Blocksberg'], 'Bibi-Blocksberg-Lied', 'Bibi Blocksberg'),
(163, array['Bibi & Tina'], 'Bibi und Tina', 'Bibi und Tina'),
(164, array['Bob der Baumeister'], 'Bob der Baumeister', 'Die Super-duper-band'),
(165, array['Nils Holgersson'], 'Nils Holgersson', 'Gil Ofarim'),
(166, array['Die Gummibärenbande'], 'Gummibärenbande', 'Die Partykids'),
(167, array['DuckTales'], 'DuckTales Theme', 'Felicia Barton'),
(168, array['Paw Patrol'], 'Paw Patrol Titelsong', 'PAW Patrol'),
(169, array['Psycho'], 'Prelude', 'Bernard Herrmann'),
(170, array['Der Exorzist'], 'Tubular Bells', 'Mike Oldfield'),
(171, array['Die Reifeprüfung'], 'Mrs. Robinson', 'Simon & Garfunkel'),
(172, array['Die unendliche Geschichte'], 'The NeverEnding Story', 'Limahl'),
(173, array['Pretty Woman'], 'Oh, Pretty Woman', 'Roy Orbison'),
(174, array['Ghost – Nachricht von Sam'], 'Unchained Melody', 'The Righteous Brothers'),
(175, array['Breakfast Club'], 'Don''t You (Forget About Me)', 'Simple Minds'),
(176, array['Rocky III'], 'Eye of the Tiger', 'Survivor'),
(177, array['Footloose'], 'Footloose', 'Kenny Loggins'),
(178, array['Robin Hood – König der Diebe'], '(Everything I Do) I Do It for You', 'Bryan Adams'),
(179, array['Matrix'], 'Clubbed to Death', 'Rob Dougan'),
(180, array['Trainspotting'], 'Lust for Life', 'Iggy Pop'),
(181, array['Blues Brothers'], 'Everybody Needs Somebody to Love', 'The Blues Brothers'),
(182, array['Fast & Furious 7'], 'See You Again', 'Wiz Khalifa feat. Charlie Puth'),
(183, array['Guardians of the Galaxy'], 'Hooked on a Feeling', 'Blue Swede'),
(184, array['Shrek'], 'All Star', 'Smash Mouth'),
(185, array['Vaiana'], 'How Far I''ll Go', 'Auliʻi Cravalho'),
(186, array['La La Land'], 'City of Stars', 'Ryan Gosling & Emma Stone'),
(187, array['A Star Is Born'], 'Shallow', 'Lady Gaga & Bradley Cooper'),
(188, array['Barbie'], 'What Was I Made For?', 'Billie Eilish'),
(189, array['2001: Odyssee im Weltraum'], 'Also sprach Zarathustra', 'Richard Strauss'),
(190, array['Apocalypse Now'], 'Walkürenritt', 'Richard Wagner'),
(191, array['Kill Bill'], 'Battle Without Honor or Humanity', 'Tomoyasu Hotei'),
(192, array['Terminator 2'], 'Main Title', 'Brad Fiedel'),
(193, array['Twilight'], 'Bella''s Lullaby', 'Carter Burwell'),
(194, array['Notting Hill'], 'She', 'Elvis Costello'),
(195, array['Philadelphia'], 'Streets of Philadelphia', 'Bruce Springsteen'),
(196, array['Dangerous Minds'], 'Gangsta''s Paradise', 'Coolio'),
(197, array['Jenseits von Afrika'], 'Main Title', 'John Barry'),
(198, array['Der mit dem Wolf tanzt'], 'The John Dunbar Theme', 'John Barry'),
(199, array['Schindlers Liste'], 'Theme from Schindler''s List', 'John Williams'),
(200, array['Vom Winde verweht'], 'Tara''s Theme', 'André Rieu & Johann Strauss Orchestra'),
(201, array['Die glorreichen Sieben'], 'The Magnificent Seven', 'Elmer Bernstein'),
(202, array['Doktor Schiwago'], 'Lara''s Theme', 'Maurice Jarre'),
(203, array['Frühstück bei Tiffany'], 'Moon River', 'Henry Mancini'),
(204, array['Sister Act'], 'I Will Follow Him', 'Sister Act Chor'),
(205, array['Chihiros Reise ins Zauberland'], 'One Summer''s Day', 'Joe Hisaishi'),
(206, array['Hangover'], 'Right Round', 'Flo Rida');
