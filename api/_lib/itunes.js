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
const otherArtists = (a = '') => a.split(/ feat\.| vs\.|,| & /i).slice(1).map((x) => x.trim()).filter(Boolean);

// Interpreten-Vergleich: "&" = "and", "Dr." = "Doctor", "The" egal
const normArtist = (s = '') =>
  norm(s.replace(/&/g, ' and '))
    .replace(/\bdr\b/g, 'doctor')
    .replace(/\bthe\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b([a-z0-9]) (?=[a-z0-9]\b)/g, '$1'); // "S.T.S." = "STS", "R.E.M." = "REM"

async function search(term, country) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({
    term,
    entity: 'song',
    limit: '20',
    country,
  })}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'kappl-hitster' } });
  if (!res.ok) {
    const err = new Error(`iTunes ${res.status}`);
    err.temporary = true; // z. B. Rate-Limit – nicht cachen
    throw err;
  }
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

const VARIANT = /remix|rem\/x|\blive\b|hardstyle|hardcore|acoustic|bootleg|\bmix\b|versi[oó]n|\bedit\b|sped up|slowed|neuaufnahme|re-?recorded|\bdemo\b|a ?cappella|unplugged|rework|re-?boot|extended|weihnacht|christmas|xmas|\((?:19|20)\d\d\)/i;

function score(r, title, artist) {
  const ts = titleScore(r, title);
  if (ts === 0) return -Infinity; // Titel muss passen
  const a = normArtist(mainArtist(artist));
  const ra = normArtist(r.artistName);
  if (!ra) {
    if (ts < 4) return -Infinity; // nicht-lateinischer Interpretname: nur bei klarem Titeltreffer
  } else if (!a || !(` ${ra} `.includes(` ${a} `) || ` ${a} `.includes(` ${ra} `))) {
    // ganze Wörter: sonst passt z. B. "Cro" auf "Charley Crockett"
    return -Infinity; // Interpret muss passen
  }
  let s = ts + 5;
  const hay = normArtist(`${r.trackName} ${r.artistName}`);
  for (const o of otherArtists(artist)) {
    const no = normArtist(o);
    if (no && hay.includes(no)) s += 4; // z. B. "vs. JXL" -> den JXL-Remix bevorzugen
  }
  // Karaoke, Instrumental, Cover, Kinderversionen: nie nehmen
  if (/karaoke|tribute|cover|instrumental|made famous|in the style|kids\b|schlagerkids|kinderlieder/i.test(`${r.trackName} ${r.artistName} ${r.collectionName}`)) return -Infinity;
  if (VARIANT.test(r.trackName) && !VARIANT.test(title)) s -= 3; // Original bevorzugen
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
  if (bestScore < 9) consider(await search(term, 'US'));

  if (!best || bestScore < 4) return null;
  return {
    previewUrl: best.previewUrl,
    artworkUrl: (best.artworkUrl100 || '').replace('100x100', '600x600'),
    appleUrl: best.trackViewUrl,
    trackName: best.trackName,
    artistName: best.artistName,
  };
}
