import { useEffect, useState } from 'react';

export function useCountdown(startedAtMs, durationSec) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!startedAtMs) return;
    const t = setInterval(() => setTick((n) => n + 1), 200);
    return () => clearInterval(t);
  }, [startedAtMs]);
  if (!startedAtMs) return durationSec;
  const left = Math.ceil(durationSec - (Date.now() - startedAtMs) / 1000);
  return Math.max(0, Math.min(durationSec, left));
}

export function TimerRing({ left, total, size = 120 }) {
  const r = size / 2 - 8;
  const c = 2 * Math.PI * r;
  const frac = total ? left / total : 0;
  return (
    <div className="timer" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} className="timer-bg" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className={`timer-fg ${left <= 5 ? 'urgent' : ''}`}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
        />
      </svg>
      <span>{left}</span>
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
              <td className="l pname">{p.name}</td>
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
            <span className="pname">{p.name}</span>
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
