// Prüft die Jahreszahlen gegen MusicBrainz (frühestes Erscheinungsdatum der Aufnahme).
// GET /api/years?from=0&n=40  ->  nur Abweichungen und nicht gefundene Songs
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const songs = require('../src/songs.json');

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const mainArtist = (a) => a.split(/ feat\.| vs\.|,| & /i)[0].trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function mbYear(title, artist) {
  const t = title.replace(/\(.*?\)/g, '').trim();
  const q = `recording:"${t.replace(/"/g, '')}" AND artist:"${mainArtist(artist).replace(/"/g, '')}"`;
  const url = `https://musicbrainz.org/ws/2/recording?fmt=json&limit=50&query=${encodeURIComponent(q)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(url, { headers: { 'User-Agent': 'kappl-hitster/1.0 (https://github.com/lukasn525/Hitser-Dartsmusic)' } });
    if (r.status === 503 || r.status === 429) {
      await sleep(1500);
      continue;
    }
    if (!r.ok) throw new Error(`MusicBrainz ${r.status}`);
    const data = await r.json();
    const wantT = norm(t);
    const wantA = norm(mainArtist(artist));
    let best = null;
    for (const rec of data.recordings || []) {
      if (norm(rec.title) !== wantT) continue;
      const credit = norm((rec['artist-credit'] || []).map((c) => c.name).join(' '));
      if (!credit.includes(wantA)) continue;
      const y = parseInt((rec['first-release-date'] || '').slice(0, 4), 10);
      if (y > 1900 && (!best || y < best)) best = y;
    }
    return best;
  }
  throw new Error('MusicBrainz nicht erreichbar');
}

export default async function handler(req, res) {
  const from = Math.max(0, parseInt(req.query?.from ?? '0', 10));
  const n = Math.min(60, Math.max(1, parseInt(req.query?.n ?? '40', 10)));
  const out = [];
  let ok = 0;
  for (const s of songs.slice(from, from + n)) {
    try {
      const mb = await mbYear(s.title, s.artist);
      if (mb === s.year) ok++;
      else out.push({ id: s.id, song: `${s.title} – ${s.artist}`, unser: s.year, musicbrainz: mb });
    } catch (e) {
      out.push({ id: s.id, song: `${s.title} – ${s.artist}`, unser: s.year, error: String(e.message || e) });
    }
    await sleep(1100); // MusicBrainz erlaubt 1 Anfrage pro Sekunde
  }
  res.status(200).json({ total: songs.length, from, geprueft: Math.min(n, songs.length - from), uebereinstimmend: ok, abweichungen: out });
}
