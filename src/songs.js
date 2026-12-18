import songsData from './songs.json';

// Alle Walk-on-Songs (für Auflösung/Anzeige) – gespielt und gesucht werden nur die bekanntesten ("active")
export const allSongs = songsData;
export const songs = songsData.filter((s) => s.active !== false);
export const songById = new Map(allSongs.map((s) => [s.id, s]));

export const norm = (s = '') =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// ---------- tippfehler-tolerante Suche über die Walk-on-Songs ----------
const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'to', 'in', 'on', 'feat', 'vs', 'der', 'die', 'das']);
const words = (s) => norm(s).split(' ').filter(Boolean);

function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// Wie gut passt ein getipptes Wort zu einem Wort im Titel/Interpreten? (0 = gar nicht)
function wordScore(q, w) {
  if (w === q) return 3;
  if (w.startsWith(q)) return q.length >= 2 ? 2.5 : 0; // Wortanfang beim Tippen
  if (q.length >= 4 && w.includes(q)) return 1.5;
  // Tippfehler: kurze Wörter (4) nur ganz, gleicher Anfangsbuchstabe; längere auch als Wortanfang
  if (q.length === 4) {
    return q[0] === w[0] && Math.abs(w.length - 4) <= 1 && lev(q, w, 1) <= 1 ? 1.8 : 0;
  }
  if (q.length < 5) return 0;
  const max = q.length >= 8 ? 2 : 1;
  if (lev(q, w, max) <= max) return 2;
  if (w.length > q.length && lev(q, w.slice(0, q.length), max) <= max) return 1.8;
  return 0;
}

const index = songs.map((s) => ({
  song: s,
  title: norm(s.title),
  // zusätzlich zusammengeschrieben, damit z. B. "tnt" -> "T.N.T." oder "nrg" -> "N-R-G" passt
  titleWords: [...words(s.title), norm(s.title).replace(/ /g, '')],
  artistWords: words(s.artist),
}));

// Wie gut passt die Suche zu Titel + Interpret? 0 = gar nicht (jedes relevante Suchwort muss passen)
export function scoreText(query, title, artist) {
  const qWords = words(query);
  const relevant = qWords.filter((w) => !STOP.has(w));
  const need = relevant.length ? relevant : qWords;
  if (!need.length) return 0;
  const tWords = [...words(title), norm(title).replace(/ /g, '')];
  const all = [...tWords, ...words(artist)];
  let total = 0;
  for (const q of need) {
    let best = 0;
    for (const w of all) best = Math.max(best, wordScore(q, w));
    if (best === 0) return 0;
    total += best;
  }
  const qn = norm(query);
  const t = norm(title);
  if (t.startsWith(qn)) total += 3;
  else if (t.includes(qn)) total += 1.5;
  return total;
}

// Walk-on-Treffer mit Score (höher = besser)
export function scoreWalkons(query) {
  const out = [];
  for (const it of index) {
    const score = scoreText(query, it.song.title, it.song.artist);
    if (score > 0) out.push({ song: it.song, score });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function searchSongs(query, limit = 8) {
  if (norm(query).length < 2) return [];
  return scoreWalkons(query)
    .slice(0, limit)
    .map((h) => h.song);
}

// ---------- Ist ein Treffer der allgemeinen Suche eigentlich ein Walk-on-Song? ----------
const baseTitle = (s = '') => norm(s.replace(/\(.*?\)|\[.*?\]|\s-\s.*$/g, ' '));
const artistTokens = (s = '') =>
  new Set(
    norm(s.replace(/&/g, ' and '))
      .replace(/\bdr\b/g, 'doctor')
      .split(' ')
      .filter((w) => w.length >= 2 && !STOP.has(w))
  );
const walkonKeys = songs.map((s) => ({ song: s, title: baseTitle(s.title), artists: artistTokens(s.artist) }));

export function findWalkon(title, artist) {
  const t = baseTitle(title);
  const a = artistTokens(artist);
  for (const k of walkonKeys) {
    if (k.title !== t) continue;
    // gleicher Titel + mindestens ein gemeinsames Interpreten-Wort (oder kein lateinischer Name)
    if (!a.size || [...a].some((w) => k.artists.has(w))) return k.song;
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
