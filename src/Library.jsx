import { useEffect, useMemo, useState } from 'react';
import { BackBar, Icon } from './components.jsx';
import { songs, norm } from './songs.js';
import { fetchHiddenSongIds, rpc } from './supabase.js';

const CODE_KEY = 'wq-lib';

// Komplette Songliste, nur mit Code. Ausgeblendete Songs kommen in keinem Spiel mehr dran.
export default function Library({ onBack }) {
  const [code, setCode] = useState(() => sessionStorage.getItem(CODE_KEY) || '');
  const [unlocked, setUnlocked] = useState(false);
  const [checking, setChecking] = useState(() => !!sessionStorage.getItem(CODE_KEY));
  const [error, setError] = useState('');

  // Code aus dieser Sitzung still prüfen, damit man nach dem Neuladen nicht neu tippen muss
  useEffect(() => {
    const saved = sessionStorage.getItem(CODE_KEY);
    if (!saved) return;
    rpc('check_library_code', { p_code: saved })
      .then((ok) => setUnlocked(!!ok))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  async function unlock(e) {
    e.preventDefault();
    setError('');
    setChecking(true);
    try {
      const ok = await rpc('check_library_code', { p_code: code });
      if (!ok) {
        setError('Falscher Code');
        return;
      }
      sessionStorage.setItem(CODE_KEY, code.trim());
      setUnlocked(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setChecking(false);
    }
  }

  if (!unlocked) {
    return (
      <div className="page">
        <BackBar onBack={onBack} />
        <form className="card" onSubmit={unlock}>
          <h2>Songliste</h2>
          <p className="muted">Hier siehst du alle Songs und kannst einzelne ausblenden. Dafür brauchst du den Code.</p>
          <label className="field">
            Code
            <input
              className="input code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="••••"
              autoComplete="off"
              autoCapitalize="none"
              inputMode="numeric"
              autoFocus
            />
          </label>
          <button className="btn primary big" disabled={checking || !code.trim()}>
            {checking ? 'Prüfe …' : 'Songliste öffnen'}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      </div>
    );
  }

  return <SongList code={sessionStorage.getItem(CODE_KEY) || code} onBack={onBack} />;
}

function SongList({ code, onBack }) {
  const [hidden, setHidden] = useState(() => new Set());
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetchHiddenSongIds()
      .then(setHidden)
      .catch((e) => setError(e.message))
      .finally(() => setLoaded(true));
  }, []);

  async function toggle(id) {
    const hide = !hidden.has(id);
    setError('');
    setHidden((h) => {
      const n = new Set(h);
      hide ? n.add(id) : n.delete(id);
      return n;
    });
    try {
      await rpc('set_song_hidden', { p_code: code, p_song: id, p_hidden: hide });
    } catch (e) {
      setError(e.message);
      setHidden((h) => {
        const n = new Set(h);
        hide ? n.delete(id) : n.add(id);
        return n;
      });
    }
  }

  // Nach Jahrzehnt gruppiert, innerhalb nach Jahr sortiert
  const groups = useMemo(() => {
    const query = norm(q);
    const list = songs
      .filter((s) => (filter === 'hidden' ? hidden.has(s.id) : true))
      .filter((s) => !query || norm(`${s.title} ${s.artist} ${s.year}`).includes(query))
      .sort((a, b) => a.year - b.year || a.title.localeCompare(b.title, 'de'));
    const map = new Map();
    for (const s of list) {
      const d = s.year < 1970 ? '50er & 60er' : `${String(Math.floor(s.year / 10) * 10).slice(-2)}er`;
      const label = s.year >= 2000 ? `${Math.floor(s.year / 10) * 10}er` : d;
      if (!map.has(label)) map.set(label, []);
      map.get(label).push(s);
    }
    return [...map.entries()];
  }, [q, filter, hidden]);

  const shown = groups.reduce((n, [, l]) => n + l.length, 0);

  return (
    <div className="page library">
      <BackBar onBack={onBack} />
      <div className="card">
        <div className="table-head">
          <h2>Songliste</h2>
          <span className="muted small">
            {songs.length - hidden.size} von {songs.length} im Spiel
          </span>
        </div>
        <div className="chips fill">
          <button className={filter === 'all' ? 'chip on' : 'chip'} onClick={() => setFilter('all')}>
            Alle ({songs.length})
          </button>
          <button className={filter === 'hidden' ? 'chip on' : 'chip'} onClick={() => setFilter('hidden')}>
            Ausgeblendet ({hidden.size})
          </button>
        </div>
        <input
          className="input small"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Titel, Interpret oder Jahr suchen …"
          autoComplete="off"
          autoCorrect="off"
          spellCheck="false"
          enterKeyHint="search"
        />
        {error && <p className="error">{error}</p>}
        {!loaded ? (
          <p className="muted">Lade …</p>
        ) : shown === 0 ? (
          <p className="muted">{filter === 'hidden' ? 'Keine Songs ausgeblendet.' : 'Nichts gefunden.'}</p>
        ) : (
          groups.map(([label, list]) => (
            <section key={label} className="lib-group">
              <h3 className="lib-head">
                {label} <span>{list.length}</span>
              </h3>
              <ul className="lib-list">
                {list.map((s) => {
                  const off = hidden.has(s.id);
                  return (
                    <li key={s.id} className={off ? 'off' : ''}>
                      <span className="lib-year">{s.year}</span>
                      <span className="lib-text">
                        <strong>{s.title}</strong>
                        <span>{s.artist}</span>
                      </span>
                      <button
                        className={`iconbtn round lib-toggle ${off ? 'is-off' : ''}`}
                        onClick={() => toggle(s.id)}
                        aria-label={off ? `${s.title} wieder einblenden` : `${s.title} ausblenden`}
                        title={off ? 'Wieder einblenden' : 'Ausblenden'}
                      >
                        <Icon name={off ? 'eye-off' : 'eye'} size={19} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
