// Prüft, welche Songs eine Vorschau haben. GET /api/check?from=0&n=10
import { createRequire } from 'node:module';
import { findPreview } from './_lib/itunes.js';

const require = createRequire(import.meta.url);
const songs = require('../src/songs.json');

export default async function handler(req, res) {
  const from = Math.max(0, parseInt(req.query?.from ?? '0', 10));
  const n = Math.min(15, Math.max(1, parseInt(req.query?.n ?? '10', 10)));
  const out = [];
  for (const s of songs.slice(from, from + n)) {
    try {
      const hit = await findPreview(s.title, s.artist);
      out.push({ id: s.id, song: `${s.title} – ${s.artist}`, match: hit ? `${hit.trackName} – ${hit.artistName}` : null });
    } catch (e) {
      out.push({ id: s.id, song: s.title, error: String(e) });
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  res.status(200).json({ total: songs.length, from, results: out });
}
