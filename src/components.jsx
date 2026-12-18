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
