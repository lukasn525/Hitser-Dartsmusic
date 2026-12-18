// Hilfs-Endpoint: Bekanntheit (Deezer-Rank) der Walk-on-Songs ermitteln.
// GET /api/ranks?from=0&n=40  ->  { results: [{ id, title, artist, rank, match }] }
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const songs = require('../src/songs.json');

const norm = (s = '') =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s-\s.*$/, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bdr\b/g, 'doctor')
    .trim();
const mainArtist = (a = '') => a.split(/ feat\.| vs\.|,| & /i)[0].trim();

async function rankFor(song) {
  const q = `${song.title} ${mainArtist(song.artist)}`;
  const res = await fetch(`https://api.deezer.com/search?${new URLSearchParams({ q, limit: '25' })}`);
  const data = await res.json();
  const t = norm(song.title);
  const a = norm(mainArtist(song.artist));
  let best = null;
  for (const r of data.data || []) {
    const rt = norm(r.title_short || r.title);
    const ra = norm(r.artist?.name);
    const titleOk = rt === t || rt.startsWith(t + ' ') || t.startsWith(rt + ' ');
    const artistOk = a && ra && (ra.includes(a) || a.includes(ra));
    if (titleOk && artistOk && (!best || r.rank > best.rank)) best = r;
  }
  return best ? { rank: best.rank, match: `${best.title} – ${best.artist?.name}` } : { rank: 0, match: null };
}

export default async function handler(req, res) {
  const from = Math.max(0, parseInt(req.query?.from ?? '0', 10));
  const n = Math.min(40, Math.max(1, parseInt(req.query?.n ?? '40', 10)));
  const results = [];
  for (const s of songs.slice(from, from + n)) {
    try {
      results.push({ id: s.id, title: s.title, artist: s.artist, ...(await rankFor(s)) });
    } catch (e) {
      results.push({ id: s.id, title: s.title, artist: s.artist, rank: null, error: String(e) });
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  res.status(200).json({ total: songs.length, from, results });
}
