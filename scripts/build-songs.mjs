// Liest scripts/walkons.txt, fasst gleiche Songs zusammen und erzeugt
// src/songs.json (für die App) und scripts/seed.sql (für Supabase).
import { readFileSync, writeFileSync } from 'node:fs';

const lines = readFileSync(new URL('./walkons.txt', import.meta.url), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

const byKey = new Map();
for (const line of lines) {
  const [player, title, artist] = line.split('|').map((s) => s.trim());
  const key = `${title.toLowerCase()}|${artist.toLowerCase()}`;
  if (!byKey.has(key)) byKey.set(key, { title, artist, players: [] });
  byKey.get(key).players.push(player);
}

const mainArtist = (a) => a.split(/ feat\.| vs\.|,| & /i)[0].trim();

// Bekanntheit (Deezer-Rank, per /api/ranks ermittelt) – nur die bekanntesten kommen ins Spiel
const ACTIVE_COUNT = 50;
// zusätzlich immer im Spiel, egal wie bekannt (Titel wie in walkons.txt)
const ALWAYS_ACTIVE = [
  "Let's Get Ready to Rhumble",
  'Ice Ice Baby',
  'Johnny B. Goode',
  'I Predict a Riot',
  'The Final Countdown',
  'Blinding Lights',
  'Hells Bells',
  'Welcome to the Jungle',
  'Sex on Fire',
  'Waterloo',
  "Can't Hold Us",
  'Pokémon Theme',
  'Just Like You',
];
// nie im Spiel (international/in DE zu unbekannt, trotz hoher Deezer-Werte)
const NEVER_ACTIVE = ["Movin' to the Sun", 'Mwaki', 'Golden'];
let ranks = {};
try {
  ranks = JSON.parse(readFileSync(new URL('./ranks.json', import.meta.url), 'utf8'));
} catch {
  /* ohne ranks.json sind alle Songs aktiv */
}

let songs = [...byKey.values()].map((s, i) => {
  const searchTerm = `${s.title} ${mainArtist(s.artist)}`;
  return {
    id: i + 1,
    rank: ranks[String(i + 1)] ?? 0,
    title: s.title,
    artist: s.artist,
    players: s.players,
    search_term: searchTerm,
    spotify_url: `https://open.spotify.com/search/${encodeURIComponent(searchTerm)}`,
  };
});

// Bekannte Darts-Spieler: nur Songs mit mindestens einem davon kommen ins Spiel
const famous = new Set(
  readFileSync(new URL('./famous-players.txt', import.meta.url), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
);
for (const name of famous) {
  if (!songs.some((s) => s.players.includes(name))) console.warn('Unbekannter Name in famous-players.txt:', name);
}
const MIN_SONG_RANK = 380000; // Song muss halbwegs bekannt sein
const activeIds = new Set(
  [...songs]
    .filter((s) => !Object.keys(ranks).length || (s.rank >= MIN_SONG_RANK && s.players.some((p) => famous.has(p))))
    .filter((s) => !NEVER_ACTIVE.includes(s.title))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, Object.keys(ranks).length ? ACTIVE_COUNT : songs.length)
    .map((s) => s.id)
);
for (const s of songs) {
  if (NEVER_ACTIVE.includes(s.title)) activeIds.delete(s.id);
  if (ALWAYS_ACTIVE.includes(s.title)) activeIds.add(s.id);
}
songs = songs.map((s) => ({ ...s, active: activeIds.has(s.id) }));

writeFileSync(new URL('../src/songs.json', import.meta.url), JSON.stringify(songs, null, 2) + '\n');

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const arr = (a) => `array[${a.map(q).join(',')}]::text[]`;
const sql =
  'insert into public.songs (id, title, artist, players, search_term, spotify_url) values\n' +
  songs
    .map((s) => `(${s.id}, ${q(s.title)}, ${q(s.artist)}, ${arr(s.players)}, ${q(s.search_term)}, ${q(s.spotify_url)})`)
    .join(',\n') +
  '\non conflict (id) do update set title = excluded.title, artist = excluded.artist, players = excluded.players,' +
  ' search_term = excluded.search_term, spotify_url = excluded.spotify_url;\n';
writeFileSync(new URL('./seed.sql', import.meta.url), sql);
writeFileSync(
  new URL('./active.sql', import.meta.url),
  `update public.songs set active = (id in (${songs.filter((s) => s.active).map((s) => s.id).join(',')}));\n`
);
writeFileSync(
  new URL('./famous.sql', import.meta.url),
  'delete from public.famous_players;\ninsert into public.famous_players (name) values\n' +
    [...famous].map((n) => `(${q(n)})`).join(',\n') +
    ';\n'
);

console.log(`${lines.length} Spieler, ${songs.length} verschiedene Songs, davon ${activeIds.size} im Spiel`);
console.log('raus:', songs.filter((s) => !s.active).map((s) => s.title).join(', '));
