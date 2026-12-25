// Allgemeine Songsuche für die Spieler (damit man nicht nur aus der Songliste des Spiels rät).
// GET /api/search?q=...  ->  { results: [{ title, artist }] }
// Quelle: Deezer (großzügige Limits, Popularität), Ersatz: iTunes.
// Covers/Karaoke/Remixe raus, pro Titel nur die bekannteste Version.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const songs = require('../src/songs.json');
// Nur bekannte Songs vorschlagen (Deezer-Rang 0–1 Mio.), damit keine Nischen-Titel auftauchen.
// Mit Rängen in songs.json: mindestens so bekannt wie der unbekannteste Spielsong (nie unter 500.000);
// ohne Ränge eine feste Grenze, die auch Schlager und ältere Hits durchlässt.
const ranked = songs.filter((s) => s.active !== false && s.rank > 0).map((s) => s.rank);
const MIN_RANK = ranked.length ? Math.max(500000, Math.min(...ranked)) : 250000;

const clean = (s = '') => s.replace(/\s+/g, ' ').trim();
const norm = (s = '') =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s-\s.*$/, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const JUNK =
  /karaoke|cover|tribute|instrumental|made famous|in the style|originally performed|as made|8[- ]?bit|lullab|piano version|workout|nightcore|sped up|slowed|remix|re-?mix|\blive\b|acoustic|bootleg|mashup|medley|parody|ringtone|backing track|playback/i;
const JUNK_ARTIST = /karaoke|tribute|cover|hit crew|party band|the hit|workout|lullaby|kids|orchestra|8-bit|ameritz|sound-?alike/i;

async function deezer(q) {
  const res = await fetch(`https://api.deezer.com/search?${new URLSearchParams({ q, limit: '50' })}`);
  if (!res.ok) throw new Error(`Deezer ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(`Deezer ${data.error.type || 'error'}`);
  return (data.data || []).map((t) => ({
    title: clean(t.title_short || t.title),
    fullTitle: clean(t.title),
    artist: clean(t.artist?.name),
    rank: t.rank || 0,
  }));
}

async function itunes(q) {
  const res = await fetch(
    `https://itunes.apple.com/search?${new URLSearchParams({ term: q, entity: 'song', limit: '50', country: 'DE' })}`
  );
  if (!res.ok) throw new Error(`iTunes ${res.status}`);
  const data = await res.json();
  // iTunes liefert grob nach Relevanz/Popularität – Reihenfolge als Rang nehmen
  return (data.results || []).map((t, i) => ({
    title: clean(t.trackName),
    fullTitle: clean(`${t.trackName} ${t.collectionName || ''}`),
    artist: clean(t.artistName),
    rank: 1000000 - i,
  }));
}

export default async function handler(req, res) {
  const q = clean(String(req.query?.q || '')).slice(0, 80);
  if (q.length < 3) {
    res.status(200).json({ results: [] });
    return;
  }
  let raw = [];
  try {
    raw = await deezer(q);
  } catch {
    try {
      raw = await itunes(q);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ results: [], error: 'Suche gerade nicht erreichbar' });
      return;
    }
  }

  // Müll raus, pro (Grund-)Titel nur die bekannteste Version
  const best = new Map();
  for (const r of raw) {
    if (!r.title || !r.artist) continue;
    if (JUNK.test(r.fullTitle) || JUNK_ARTIST.test(r.artist)) continue;
    if (r.rank < MIN_RANK) continue; // zu unbekannt
    const key = norm(r.title);
    if (!key) continue;
    const prev = best.get(key);
    if (!prev || r.rank > prev.rank) best.set(key, r);
  }
  const results = [...best.values()]
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 12)
    .map(({ title, artist, rank }) => ({ title: title.replace(/\s*\((feat|with)\.? [^)]*\)/i, ''), artist, rank }));

  res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');
  res.status(200).json({ results });
}
