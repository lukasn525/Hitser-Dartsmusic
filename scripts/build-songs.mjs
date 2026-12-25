// Liest scripts/songs.txt (Jahr | Titel | Interpret) und erzeugt
// src/songs.json (für die App) und scripts/seed.sql (für Supabase).
import { readFileSync, writeFileSync } from 'node:fs';

const lines = readFileSync(new URL('./songs.txt', import.meta.url), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

const mainArtist = (a) => a.split(/ feat\.| vs\.|,| & /i)[0].trim();
// IDs ab 1001: die alten Walk-on-Songs (1–115) bleiben für alte Räume in der Datenbank, aber inaktiv
const ID_OFFSET = 1000;

const seen = new Set();
const songs = lines.map((line, i) => {
  const [yearRaw, title, artist] = line.split('|').map((s) => s.trim());
  const year = parseInt(yearRaw, 10);
  if (!title || !artist || !(year >= 1900 && year <= 2100)) throw new Error(`Zeile kaputt: ${line}`);
  const key = `${title.toLowerCase()}|${artist.toLowerCase()}`;
  if (seen.has(key)) throw new Error(`Doppelt: ${line}`);
  seen.add(key);
  const searchTerm = `${title} ${mainArtist(artist)}`;
  return {
    id: ID_OFFSET + i + 1,
    title,
    artist,
    year,
    search_term: searchTerm,
    spotify_url: `https://open.spotify.com/search/${encodeURIComponent(searchTerm)}`,
    active: true,
  };
});

writeFileSync(new URL('../src/songs.json', import.meta.url), JSON.stringify(songs, null, 2) + '\n');

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const sql =
  'update public.songs set active = false;\n' +
  'insert into public.songs (id, title, artist, year, search_term, spotify_url, active) values\n' +
  songs
    .map((s) => `(${s.id}, ${q(s.title)}, ${q(s.artist)}, ${s.year}, ${q(s.search_term)}, ${q(s.spotify_url)}, true)`)
    .join(',\n') +
  '\non conflict (id) do update set title = excluded.title, artist = excluded.artist, year = excluded.year,' +
  ' search_term = excluded.search_term, spotify_url = excluded.spotify_url, active = true;\n';
writeFileSync(new URL('./seed.sql', import.meta.url), sql);

const decades = {};
for (const s of songs) decades[`${Math.floor(s.year / 10) * 10}er`] = (decades[`${Math.floor(s.year / 10) * 10}er`] || 0) + 1;
console.log(`${songs.length} Songs`, decades);
