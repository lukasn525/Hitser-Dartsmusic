// Sucht über die iTunes-Search-API die 30-Sekunden-Vorschau eines Songs.
// GET /api/preview?title=...&artist=...
// Antwort: { previewUrl, artworkUrl, appleUrl, trackName, artistName } oder { previewUrl: null }

const norm = (s = '') =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const mainArtist = (a = '') => a.split(/ feat\.| vs\.|,| & /i)[0].trim();

async function search(term, country) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({
    term,
    entity: 'song',
    limit: '15',
    country,
  })}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'darts-walkon-quiz' } });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || []).filter((r) => r.previewUrl);
}

function score(r, title, artist) {
  const t = norm(title);
  const a = norm(mainArtist(artist));
  const rt = norm(r.trackName);
  const ra = norm(r.artistName);
  let s = 0;
  if (rt === t) s += 6;
  else if (rt.startsWith(t) || t.startsWith(rt)) s += 4;
  else if (rt.includes(t) || t.includes(rt)) s += 2;
  if (a && (ra.includes(a) || a.includes(ra))) s += 5;
  if (/karaoke|tribute|cover|instrumental|made famous/i.test(`${r.trackName} ${r.artistName} ${r.collectionName}`)) s -= 6;
  return s;
}

export default async function handler(req, res) {
  const { title = '', artist = '' } = req.query || {};
  if (!title) {
    res.status(400).json({ error: 'title fehlt' });
    return;
  }
  try {
    const term = `${title} ${mainArtist(artist)}`.trim();
    let results = await search(term, 'DE');
    if (!results.length) results = await search(term, 'US');
    if (!results.length) results = await search(title, 'DE');

    let best = null;
    let bestScore = -Infinity;
    for (const r of results) {
      const s = score(r, title, artist);
      if (s > bestScore) {
        best = r;
        bestScore = s;
      }
    }

    res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=86400');
    if (!best || bestScore < 4) {
      res.status(200).json({ previewUrl: null });
      return;
    }
    res.status(200).json({
      previewUrl: best.previewUrl,
      artworkUrl: (best.artworkUrl100 || '').replace('100x100', '600x600'),
      appleUrl: best.trackViewUrl,
      trackName: best.trackName,
      artistName: best.artistName,
    });
  } catch (e) {
    res.status(200).json({ previewUrl: null, error: String(e) });
  }
}
