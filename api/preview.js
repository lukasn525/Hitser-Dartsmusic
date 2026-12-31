// GET /api/preview?id=7 -> 30-Sekunden-Vorschau von iTunes. ?id=all prüft die ganze Liste.
import { songs, norm } from '../src/hymnen.js';

const JUNK = /karaoke|tribute|instrumental|cover|made famous|in the style|remix|\blive\b|sped up|slowed|acoustic|8 bit|ringtone/;
const hit = (text, pattern) => !pattern || pattern.split('|').some((p) => ` ${text} `.includes(` ${p}`));

async function find(s) {
  for (const country of ['DE', 'US']) {
    const res = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term: s.q, entity: 'song', limit: '30', country })}`);
    if (!res.ok) throw new Error(`iTunes ${res.status}`);
    const list = ((await res.json()).results || []).filter(
      (r) => r.previewUrl && hit(norm(r.trackName), s.t) && hit(norm(r.artistName), s.a)
    );
    const best = list.find((r) => !JUNK.test(norm(`${r.trackName} ${r.artistName} ${r.collectionName}`))) || (s.a && list[0]);
    if (best) return { id: s.id, url: best.previewUrl, track: best.trackName, artist: best.artistName };
  }
  return { id: s.id, url: null };
}

export default async function handler(req, res) {
  const { id } = req.query;
  try {
    if (id === 'all') {
      const out = [];
      for (const s of songs) out.push(await find(s).catch((e) => ({ id: s.id, error: String(e) })));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(out);
    }
    const s = songs.find((x) => x.id === Number(id));
    if (!s) return res.status(400).json({ error: 'unbekannte id' });
    const r = await find(s);
    res.setHeader('Cache-Control', `public, s-maxage=${r.url ? 604800 : 3600}`);
    res.status(200).json(r);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ url: null, retry: true, error: String(e) });
  }
}
