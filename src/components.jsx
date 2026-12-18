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

// Live-Tabelle zwischen den Runden: Platz (mit Bewegung), Song/Spieler-Treffer, Rundenpunkte, Gesamt, Joker
export function LiveTable({ players, highlightId, showRound = true, limit }) {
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
          {showRound && <th title="Darts-Spieler">🎯</th>}
          {showRound && <th>Runde</th>}
          <th>Gesamt</th>
          <th title="Joker übrig">🃏</th>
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
              <td className="jok">{p.jokers_left ?? 2}</td>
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
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="30" fill="#111" />
        <circle cx="32" cy="32" r="24" fill="#c8102e" />
        <circle cx="32" cy="32" r="18" fill="#f3ead3" />
        <circle cx="32" cy="32" r="12" fill="#00843d" />
        <circle cx="32" cy="32" r="5" fill="#c8102e" />
      </svg>
      <div>
        <strong>Walk-on Quiz</strong>
        {!small && <span>Darts-WM Edition</span>}
      </div>
    </div>
  );
}
