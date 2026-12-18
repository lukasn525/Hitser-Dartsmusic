// Gemeinsame Logik: passende 30-Sekunden-Vorschau über die iTunes-Search-API finden.

export const norm = (s = '') =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const mainArtist = (a = '') => a.split(/ feat\.| vs\.|,| & /i)[0].trim();

async function search(term, country) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({
    term,
    entity: 'song',
    limit: '20',
    country,
  })}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'darts-walkon-quiz' } });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || []).filter((r) => r.previewUrl);
}

function titleScore(r, title) {
  const t = norm(title);
  const rt = norm(r.trackName);
  if (!t || !rt) return 0;
  if (rt === t) return 6;
  if (rt.startsWith(t + ' ') || t.startsWith(rt + ' ')) return 4;
  if (` ${rt} `.includes(` ${t} `) || ` ${t} `.includes(` ${rt} `)) return 2;
  return 0;
}

function score(r, title, artist) {
  const ts = titleScore(r, title);
  if (ts === 0) return -Infinity; // Titel muss passen
  const a = norm(mainArtist(artist));
  const ra = norm(r.artistName);
  let s = ts;
  if (a && (ra.includes(a) || a.includes(ra))) s += 5;
  if (/karaoke|tribute|cover|instrumental|made famous|in the style/i.test(`${r.trackName} ${r.artistName} ${r.collectionName}`)) s -= 8;
  return s;
}

export async function findPreview(title, artist) {
  const term = `${title} ${mainArtist(artist)}`.trim();
  const seen = new Set();
  let best = null;
  let bestScore = -Infinity;
  const consider = (list) => {
    for (const r of list) {
      if (seen.has(r.trackId)) continue;
      seen.add(r.trackId);
      const s = score(r, title, artist);
      if (s > bestScore) {
        best = r;
        bestScore = s;
      }
    }
  };
  consider(await search(term, 'DE'));
  if (bestScore < 7) consider(await search(term, 'US'));
  if (bestScore < 7) consider(await search(title, 'DE'));

  // Titel allein reicht nur bei exaktem Treffer, sonst muss auch der Interpret passen
  if (!best || bestScore < 6) return null;
  return {
    previewUrl: best.previewUrl,
    artworkUrl: (best.artworkUrl100 || '').replace('100x100', '600x600'),
    appleUrl: best.trackViewUrl,
    trackName: best.trackName,
    artistName: best.artistName,
  };
}
