import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export const AVATARS = ['⛷️', '🏂', '🎿', '🍺', '🥨', '🧀', '🏔️', '❄️', '🦌', '🔥', '🎧', '🕺'];

export function useCountdown(startedAtMs, durationSec, pausedAtMs = null) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!startedAtMs || pausedAtMs) return;
    const t = setInterval(() => setTick((n) => n + 1), 200);
    return () => clearInterval(t);
  }, [startedAtMs, pausedAtMs]);
  if (!startedAtMs) return durationSec;
  const left = Math.ceil(durationSec - ((pausedAtMs ?? Date.now()) - startedAtMs) / 1000);
  return Math.max(0, Math.min(durationSec, left));
}

// Pause: Countdown einfrieren und beim Weiterspielen den Start um die Pausendauer verschieben.
// Gemessen mit der eigenen Uhr, damit falsch gehende Handy-Uhren keine Rolle spielen.
export function usePausedStart(startedAtMs, paused) {
  const [shift, setShift] = useState(0);
  const [pausedAt, setPausedAt] = useState(paused ? Date.now() : null);
  const pausedRef = useRef(pausedAt);
  useEffect(() => {
    setShift(0);
  }, [startedAtMs]);
  useEffect(() => {
    if (paused && pausedRef.current == null) {
      pausedRef.current = Date.now();
      setPausedAt(pausedRef.current);
    } else if (!paused && pausedRef.current != null) {
      const gap = Date.now() - pausedRef.current;
      pausedRef.current = null;
      setPausedAt(null);
      setShift((s) => s + gap);
    }
  }, [paused]);
  return [startedAtMs ? startedAtMs + shift : startedAtMs, pausedAt];
}

export function TimerRing({ left, total, size = 120, paused = false }) {
  const stroke = size >= 120 ? 7 : 6;
  const r = size / 2 - stroke;
  const c = 2 * Math.PI * r;
  const frac = total ? left / total : 0;
  return (
    <div className={`timer ${paused ? 'paused' : ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} className="timer-bg" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className={`timer-fg ${left <= 5 ? 'urgent' : ''}`}
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
        />
      </svg>
      <span>{left}</span>
      {paused && size >= 120 && <em className="timer-paused">Pause</em>}
    </div>
  );
}

export function Leaderboard({ players, highlightId, showRound = false, limit }) {
  const list = limit ? players.slice(0, limit) : players;
  return (
    <ol className="board">
      {list.map((p, i) => (
        <li key={p.id} className={p.id === highlightId ? 'me' : ''}>
          <span className="rank">{i + 1}</span>
          <span className="pname">{p.name}</span>
          {showRound && (
            <span className={`delta ${p.last_round_points > 0 ? 'ok' : 'no'}`}>
              {p.last_round_points > 0 ? `+${p.last_round_points}` : '–'}
            </span>
          )}
          <span className="score">{p.score}</span>
        </li>
      ))}
    </ol>
  );
}

// Live-Tabelle zwischen den Runden: Platz (mit Bewegung), Song/Jahr-Treffer, Rundenpunkte, Gesamt, Joker
export function LiveTable({ players, highlightId, showRound = true, showJokers = true, limit }) {
  const rankOf = (list, key) => {
    const sorted = [...list].sort((a, b) => key(b) - key(a));
    const map = new Map();
    sorted.forEach((p, i) => {
      const prev = sorted[i - 1];
      map.set(p.id, prev && key(prev) === key(p) ? map.get(prev.id) : i + 1);
    });
    return map;
  };
  const now = rankOf(players, (p) => p.score);
  const before = rankOf(players, (p) => p.score - (showRound ? p.last_round_points || 0 : 0));
  const rows = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const list = limit ? rows.slice(0, limit) : rows;
  const mark = (v) => (v === true ? <span className="ok">✓</span> : v === false ? <span className="no">✗</span> : <span className="no">–</span>);
  return (
    <table className="livetable">
      <thead>
        <tr>
          <th>#</th>
          <th className="l">Name</th>
          {showRound && <th title="Song">🎵</th>}
          {showRound && <th title="Jahr">📅</th>}
          {showRound && <th>Runde</th>}
          <th>Gesamt</th>
          {showJokers && <th title="Joker übrig">🃏</th>}
        </tr>
      </thead>
      <tbody>
        {list.map((p) => {
          const r = now.get(p.id);
          const diff = before.get(p.id) - r;
          return (
            <tr key={p.id} className={p.id === highlightId ? 'me' : ''}>
              <td className="rank">
                {r}
                {showRound && diff > 0 && <span className="up">▲{diff}</span>}
                {showRound && diff < 0 && <span className="down">▼{-diff}</span>}
              </td>
              <td className="l pname">
                <span className="av">{p.avatar || '⛷️'}</span>
                {p.name}
              </td>
              {showRound && <td>{mark(p.last_round_correct)}</td>}
              {showRound && <td>{mark(p.last_round_player_correct)}</td>}
              {showRound && <td className={p.last_round_points > 0 ? 'plus' : 'zero'}>{p.last_round_points > 0 ? `+${p.last_round_points}` : '0'}</td>}
              <td className="total">{p.score}</td>
              {showJokers && <td className="jok">{p.jokers_left ?? 2}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function Podium({ players }) {
  const top = players.slice(0, 3);
  const order = [top[1], top[0], top[2]];
  const place = [2, 1, 3];
  return (
    <div className="podium">
      {order.map((p, i) =>
        p ? (
          <div key={p.id} className={`step s${place[i]}`}>
            <span className="medal">{['🥇', '🥈', '🥉'][place[i] - 1]}</span>
            <span className="pname">
              {p.avatar || '⛷️'} {p.name}
            </span>
            <span className="pts">{p.score}</span>
            <div className="block">{place[i]}</div>
          </div>
        ) : (
          <div key={i} className="step empty" />
        )
      )}
    </div>
  );
}

export function Logo({ small }) {
  return (
    <div className={`logo ${small ? 'small' : ''}`}>
      <LogoMark />
      <div>
        <strong>Kappl Hitster</strong>
        {!small && <span>Après-Ski Edition</span>}
      </div>
    </div>
  );
}

// Berg mit Schneekappe, Mond und Note
export function LogoMark() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="lg-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e3a8a" />
          <stop offset="1" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#lg-sky)" />
      <circle cx="47" cy="17" r="6" fill="#fde68a" />
      <path d="M4 52 L24 22 L33 34 L41 26 L60 52 Z" fill="#e2e8f0" />
      <path d="M24 22 L18 31 L22 30 L25 33 L28 29 L30 31 Z" fill="#fff" />
      <path d="M41 26 L36 33 L40 32 L43 34 L45 31 Z" fill="#fff" />
      <path d="M4 52 L60 52 L60 46 Q46 41 32 46 Q18 51 4 45 Z" fill="#f8fafc" />
      <path d="M12 41 L12 30 L19 28 L19 39" fill="none" stroke="#ef4444" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <ellipse cx="10" cy="41" rx="3" ry="2.2" fill="#ef4444" />
      <ellipse cx="17" cy="39" rx="3" ry="2.2" fill="#ef4444" />
    </svg>
  );
}

// Wer hat schon geantwortet? Avatare leuchten auf, sobald jemand getippt hat.
export function AnsweredStrip({ players, isDone, big = false }) {
  if (!players.length) return null;
  return (
    <ul className={`answered-strip ${big ? 'big' : ''}`}>
      {players.map((p) => {
        const done = isDone(p);
        return (
          <li key={p.id} className={done ? 'done' : ''} title={p.name}>
            <span className="av">{p.avatar || '⛷️'}</span>
            <span className="nm">{p.name}</span>
          </li>
        );
      })}
    </ul>
  );
}

// Jahr am Rad drehen (Scroll-Snap), für den Modus "Jahr eintippen"
const WHEEL_ITEM = 52;
export function YearWheel({ min = 1950, max = new Date().getFullYear(), value, onChange }) {
  const ref = useRef(null);
  const timer = useRef(null);
  const years = [];
  for (let y = min; y <= max; y++) years.push(y);

  useEffect(() => {
    if (ref.current) ref.current.scrollTop = (value - min) * WHEEL_ITEM;
    // nur beim ersten Anzeigen positionieren
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onScroll() {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const y = Math.min(max, Math.max(min, min + Math.round(el.scrollTop / WHEEL_ITEM)));
      if (y !== value) onChange(y);
    }, 60);
  }

  function step(d) {
    const y = Math.min(max, Math.max(min, value + d));
    onChange(y);
    ref.current?.scrollTo({ top: (y - min) * WHEEL_ITEM, behavior: 'smooth' });
  }

  return (
    <div className="wheel-wrap">
      <button type="button" className="wheel-step" onClick={() => step(-1)} aria-label="Ein Jahr früher">
        −
      </button>
      <div className="wheel" ref={ref} onScroll={onScroll}>
        <div className="wheel-pad" />
        {years.map((y) => (
          <div key={y} className={`wheel-item ${y === value ? 'on' : ''}`}>
            {y}
          </div>
        ))}
        <div className="wheel-pad" />
      </div>
      <button type="button" className="wheel-step" onClick={() => step(1)} aria-label="Ein Jahr später">
        +
      </button>
    </div>
  );
}

// Jahreszahl zählt bei der Auflösung kurz hoch und bleibt dann stehen
export function CountUpYear({ year }) {
  const [shown, setShown] = useState(year - 25);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(year);
      return;
    }
    const start = performance.now();
    const from = year - 25;
    let raf;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / 900);
      setShown(Math.round(from + (year - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [year]);
  return <span className="countup">{shown}</span>;
}

// kleiner Schneeflocken-Burst + kurze Vibration bei richtiger Antwort
export function SnowBurst({ show }) {
  useEffect(() => {
    if (show) navigator.vibrate?.([40, 30, 60]);
  }, [show]);
  if (!show) return null;
  const flakes = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const r = 80 + (i % 3) * 28;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r - 10, d: (i % 4) * 0.04 };
  });
  return (
    <div className="burst" aria-hidden="true">
      {flakes.map((f, i) => (
        <span key={i} style={{ '--x': `${f.x}px`, '--y': `${f.y}px`, animationDelay: `${f.d}s` }}>
          ❄
        </span>
      ))}
    </div>
  );
}

// Albumcover für die Handys (gleiche Vorschau-API wie beim Admin, per CDN gecacht)
const coverCache = new Map();
export function useCover(song) {
  const [url, setUrl] = useState(() => (song ? coverCache.get(song.id) || null : null));
  useEffect(() => {
    if (!song) return;
    if (coverCache.has(song.id)) {
      setUrl(coverCache.get(song.id));
      return;
    }
    let off = false;
    fetch(`/api/preview?${new URLSearchParams({ title: song.title, artist: song.artist })}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.retry) coverCache.set(song.id, d.artworkUrl || null);
        if (!off) setUrl(d.artworkUrl || null);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [song]);
  return url;
}

// Schlichte Linien-Icons (statt Emoji-Symbolen, die auf jedem Handy anders aussehen)
export function Icon({ name, size = 20 }) {
  const p = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };
  if (name === 'play')
    return (
      <svg {...p}>
        <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" />
      </svg>
    );
  if (name === 'pause')
    return (
      <svg {...p}>
        <rect x="6.5" y="5" width="3.8" height="14" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="13.7" y="5" width="3.8" height="14" rx="1.2" fill="currentColor" stroke="none" />
      </svg>
    );
  if (name === 'restart')
    return (
      <svg {...p}>
        <path d="M4 12a8 8 0 1 0 2.4-5.7" />
        <path d="M4 4v4.5h4.5" />
      </svg>
    );
  if (name === 'menu')
    return (
      <svg {...p}>
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
    );
  if (name === 'back')
    return (
      <svg {...p}>
        <path d="M15 5l-7 7 7 7" />
      </svg>
    );
  if (name === 'eye')
    return (
      <svg {...p}>
        <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  if (name === 'eye-off')
    return (
      <svg {...p}>
        <path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16.8 16.8 0 0 1-2.6 3.4" />
        <path d="M6.6 6.6C4 8.3 2.5 12 2.5 12S6 18.5 12 18.5a9.3 9.3 0 0 0 5.4-1.7" />
        <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
        <path d="M3 3l18 18" />
      </svg>
    );
  if (name === 'close')
    return (
      <svg {...p}>
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    );
  if (name === 'external')
    return (
      <svg {...p}>
        <path d="M14 5h5v5" />
        <path d="M19 5l-8 8" />
        <path d="M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V8.5A1.5 1.5 0 0 1 6.5 7H10" />
      </svg>
    );
  return null;
}

// Kopfzeile eines aufgelösten Songs: kleines Cover + Titel/Interpret
export function SongHead({ song, cover }) {
  return (
    <div className="songhead">
      {cover ? <img className="tile" src={cover} alt="" /> : <div className="tile placeholder">♪</div>}
      <div className="songhead-text">
        <strong>{song.title}</strong>
        <span>{song.artist}</span>
      </div>
    </div>
  );
}

// Haupt-Aktion unten am Bildschirmrand. Hängt direkt am <body>, weil Karten mit Glas-Effekt
// (backdrop-filter) sonst den Bezugsrahmen für position: fixed bilden.
export function Dock({ children }) {
  return createPortal(<div className="dock">{children}</div>, document.body);
}

// Unteres Blatt (Menü, Regeln). Natives <dialog>: Zurück-Geste/Escape schließen es.
export function Sheet({ open, onClose, title, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-body">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="iconbtn round" onClick={onClose} aria-label="Schließen">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Rules() {
  return (
    <ol className="rules">
      <li>
        <strong>Song erraten.</strong> Ein Hit läuft über die Box am Admin-Handy. Such ihn am eigenen Handy – je schneller richtig,
        desto mehr Punkte (so viele wie Sekunden übrig).
      </li>
      <li>
        <strong>Auflösung.</strong> Der Admin zeigt, welcher Song es war.
      </li>
      <li>
        <strong>Jahr raten.</strong> Alle haben 15 Sekunden: Entweder aus 4 Jahren wählen (Punkte = Restsekunden, zwei
        50:50-Joker pro Spieler) oder das Jahr eindrehen (exakt 15 Punkte, pro Jahr daneben 3 weniger).
      </li>
      <li>
        <strong>Gewinnen.</strong> Nach der letzten Runde gewinnt, wer die meisten Punkte hat.
      </li>
    </ol>
  );
}

// Aufgefächerte Jahreskarten fürs Startmenü
const FAN = [
  { y: 1976, c: 'deep' },
  { y: 1989, c: 'ice' },
  { y: 2003, c: 'gold' },
  { y: 1996, c: 'snow' },
  { y: 2013, c: 'deep' },
];
export function YearFan() {
  return (
    <div className="fan" aria-hidden="true">
      {FAN.map((f) => (
        <div key={f.y} className={`fancard ${f.c}`}>
          <span className="fan-note">♪</span>
          <strong>{f.y}</strong>
        </div>
      ))}
    </div>
  );
}

export function BackBar({ onBack, label = 'Startmenü' }) {
  return (
    <header className="topbar">
      <button className="backbtn" onClick={onBack}>
        <Icon name="back" size={18} /> {label}
      </button>
    </header>
  );
}

// Menü im Spiel: Weiterspielen, Regeln, später weiterspielen und eine Aktion mit Rückfrage
// (Mitspieler: aussteigen, Admin: Spiel für alle beenden)
export function GameMenu({ open, onClose, info, onRules, onLater, danger }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title={confirming ? danger.label : 'Menü'}>
      {info && !confirming && <p className="muted small sheet-info">{info}</p>}
      {confirming ? (
        <div className="stack">
          <p className="muted">{danger.confirm}</p>
          <button
            className="btn big danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await danger.action();
              } finally {
                setBusy(false);
              }
            }}
          >
            {danger.cta || 'Ja, ' + danger.label.charAt(0).toLowerCase() + danger.label.slice(1)}
          </button>
          <button className="btn big" onClick={() => setConfirming(false)}>
            Abbrechen
          </button>
        </div>
      ) : (
        <div className="stack">
          <button className="btn primary big" onClick={onClose}>
            Weiterspielen
          </button>
          <button className="btn big" onClick={onRules}>
            Spielregeln
          </button>
          <button className="btn big" onClick={onLater}>
            Später weiterspielen
          </button>
          {danger && (
            <button className="btn big danger" onClick={() => setConfirming(true)}>
              {danger.label}
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}
