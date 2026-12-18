// Allgemeine Songsuche für die Spieler (damit man nicht nur aus der Walk-on-Liste rät).
// GET /api/search?q=...  ->  { results: [{ title, artist }] }
// Quelle: Deezer (großzügige Limits), Ersatz: iTunes.

const clean = (s = '') => s.replace(/\s+/g, ' ').trim();

async function deezer(q) {
  const res = await fetch(`https://api.deezer.com/search?${new URLSearchParams({ q, limit: '25' })}`);
  if (!res.ok) throw new Error(`Deezer ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(`Deezer ${data.error.type || 'error'}`);
  return (data.data || []).map((t) => ({ title: clean(t.title_short || t.title), artist: clean(t.artist?.name) }));
}

async function itunes(q) {
  const res = await fetch(
    `https://itunes.apple.com/search?${new URLSearchParams({ term: q, entity: 'song', limit: '25', country: 'DE' })}`
  );
  if (!res.ok) throw new Error(`iTunes ${res.status}`);
  const data = await res.json();
  return (data.results || []).map((t) => ({ title: clean(t.trackName), artist: clean(t.artistName) }));
}

export default async function handler(req, res) {
  const q = clean(String(req.query?.q || '')).slice(0, 80);
  if (q.length < 3) {
    res.status(200).json({ results: [] });
    return;
  }
  let results = [];
  try {
    results = await deezer(q);
  } catch {
    try {
      results = await itunes(q);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ results: [], error: 'Suche gerade nicht erreichbar' });
      return;
    }
  }
  const seen = new Set();
  const unique = [];
  for (const r of results) {
    if (!r.title || !r.artist) continue;
    const key = `${r.title.toLowerCase()}|${r.artist.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(r);
  }
  res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');
  res.status(200).json({ results: unique.slice(0, 15) });
}
