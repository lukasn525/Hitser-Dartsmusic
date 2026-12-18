// GET /api/preview?title=...&artist=...
// Antwort: { previewUrl, artworkUrl, appleUrl, trackName, artistName } oder { previewUrl: null }
import { findPreview } from './_lib/itunes.js';

export default async function handler(req, res) {
  const { title = '', artist = '' } = req.query || {};
  if (!title) {
    res.status(400).json({ error: 'title fehlt' });
    return;
  }
  try {
    const hit = await findPreview(title, artist);
    // Treffer eine Woche cachen, "nichts gefunden" nur einen Tag
    res.setHeader('Cache-Control', hit ? 'public, s-maxage=604800, stale-while-revalidate=86400' : 'public, s-maxage=86400');
    res.status(200).json(hit || { previewUrl: null });
  } catch (e) {
    // vorübergehender Fehler (z. B. Rate-Limit): nicht cachen, Client darf erneut fragen
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ previewUrl: null, error: String(e), retry: true });
  }
}
