import songsData from './songs.json';

export const songs = songsData;
export const songById = new Map(songs.map((s) => [s.id, s]));

export const norm = (s = '') =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const index = songs.map((s) => ({ song: s, title: norm(s.title), artist: norm(s.artist) }));

// Suche für die Spieler: nur Titel und Interpret, ab 2 Zeichen.
export function searchSongs(query, limit = 8) {
  const q = norm(query);
  if (q.length < 2) return [];
  const words = q.split(' ');
  const hits = [];
  for (const it of index) {
    const hay = `${it.title} ${it.artist}`;
    if (!words.every((w) => hay.includes(w))) continue;
    let rank = 3;
    if (it.title.startsWith(q)) rank = 0;
    else if (it.title.includes(q)) rank = 1;
    else if (it.artist.includes(q)) rank = 2;
    hits.push({ rank, song: it.song });
  }
  hits.sort((a, b) => a.rank - b.rank || a.song.title.localeCompare(b.song.title));
  return hits.slice(0, limit).map((h) => h.song);
}

// Prüft, ob ein Treffer der allgemeinen Suche eigentlich ein Walk-on-Song ist.
const baseTitle = (s = '') => norm(s.replace(/\(.*?\)|\[.*?\]|-\s.*$/g, ' '));
const artistKey = (s = '') =>
  norm(s.replace(/&/g, ' and '))
    .replace(/\bdr\b/g, 'doctor')
    .replace(/\bthe\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const walkonKeys = songs.map((s) => ({
  song: s,
  title: baseTitle(s.title),
  artist: artistKey(s.artist.split(/ feat\.| vs\.|,| & /i)[0]),
}));

export function findWalkon(title, artist) {
  const t = baseTitle(title);
  const a = artistKey(artist);
  for (const k of walkonKeys) {
    if (k.title !== t) continue;
    if (!k.artist || !a || a.includes(k.artist) || k.artist.includes(a)) return k.song;
  }
  return null;
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Ordnet lokale Audiodateien den Songs zu (über den Dateinamen).
export function matchLocalFiles(files) {
  const map = new Map();
  const prepared = [...files].map((f) => ({ file: f, name: norm(f.name.replace(/\.[^.]+$/, '')) }));
  for (const s of songs) {
    const t = norm(s.title);
    const a = norm(s.artist.split(/ feat\.| vs\.|,| & /i)[0]);
    let best = null;
    let bestScore = 0;
    for (const p of prepared) {
      let sc = 0;
      const padded = ` ${p.name} `;
      if (padded.includes(` ${t} `)) sc += 3;
      else continue;
      if (a && p.name.includes(a)) sc += 2;
      if (sc > bestScore) {
        best = p;
        bestScore = sc;
      }
    }
    if (best) map.set(s.id, best.file);
  }
  return map;
}
