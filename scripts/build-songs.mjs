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

const songs = [...byKey.values()].map((s, i) => {
  const searchTerm = `${s.title} ${mainArtist(s.artist)}`;
  return {
    id: i + 1,
    title: s.title,
    artist: s.artist,
    players: s.players,
    search_term: searchTerm,
    spotify_url: `https://open.spotify.com/search/${encodeURIComponent(searchTerm)}`,
  };
});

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

console.log(`${lines.length} Spieler, ${songs.length} verschiedene Songs`);
