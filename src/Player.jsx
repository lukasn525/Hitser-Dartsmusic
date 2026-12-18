import { useEffect, useRef, useState } from 'react';
import { rpc, watchRoom } from './supabase.js';
import { findWalkon, norm, searchSongs, songById } from './songs.js';

const searchCache = new Map();

// Walk-on-Treffer und allgemeine Suchtreffer gemischt und einheitlich sortiert,
// damit man den Walk-on-Songs in der Liste nicht ansieht, dass sie welche sind.
function useMixedSearch(query) {
  const q = query.trim();
  const [state, setState] = useState({ q: '', items: [], loading: false });

  useEffect(() => {
    if (q.length < 3) {
      setState({ q, items: [], loading: false });
      return;
    }
    let cancelled = false;
    const build = (external) => {
      const map = new Map();
      const add = (title, artist, song) => {
        const key = song ? `w${song.id}` : `x${norm(title)}|${norm(artist)}`;
        if (!map.has(key)) map.set(key, { key, title: song ? song.title : title, artist: song ? song.artist : artist, songId: song?.id ?? null });
      };
      for (const s of searchSongs(q, 10)) add(s.title, s.artist, s);
      for (const r of external) add(r.title, r.artist, findWalkon(r.title, r.artist));
      const nq = norm(q);
      const rank = (it) => {
        const t = norm(it.title);
        if (t.startsWith(nq)) return 0;
        if (t.includes(nq)) return 1;
        if (norm(it.artist).includes(nq)) return 2;
        return 3;
      };
      return [...map.values()]
        .map((it, i) => ({ it, r: rank(it), i }))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .slice(0, 14)
        .map((x) => x.it);
    };

    if (searchCache.has(q)) {
      setState({ q, items: build(searchCache.get(q)), loading: false });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    const t = setTimeout(async () => {
      let external = [];
      try {
        const data = await (await fetch(`/api/search?${new URLSearchParams({ q })}`)).json();
        external = data.results || [];
        if (!data.error) searchCache.set(q, external);
      } catch {
        /* nur Walk-on-Treffer zeigen */
      }
      if (!cancelled) setState({ q, items: build(external), loading: false });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  return state;
}
import { Leaderboard, Logo, Podium, TimerRing, useCountdown } from './components.jsx';

const STORE = 'wq-player';
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || null;
  } catch {
    return null;
  }
};
const save = (s) => {
  try {
    if (s) localStorage.setItem(STORE, JSON.stringify(s));
    else localStorage.removeItem(STORE);
  } catch {
    /* ignore */
  }
};

export default function Player() {
  const urlCode = new URLSearchParams(window.location.search).get('code') || '';
  const [me, setMe] = useState(() => {
    const s = load();
    if (s && urlCode && s.code !== urlCode.toUpperCase()) return null;
    return s;
  });
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);

  useEffect(() => {
    if (!me?.roomId) return;
    return watchRoom(me.roomId, {
      onRoom: (r) => {
        if (!r) {
          save(null);
          setMe(null);
          return;
        }
        setRoom(r);
      },
      onPlayers: setPlayers,
    });
  }, [me?.roomId]);

  if (!me) return <Join initialCode={urlCode} onJoined={(s) => (save(s), setMe(s))} />;

  const leave = () => {
    save(null);
    setMe(null);
    setRoom(null);
    window.history.replaceState(null, '', '/');
  };

  if (!room) {
    return (
      <div className="page">
        <Logo />
        <div className="card center">Verbinde …</div>
      </div>
    );
  }

  const self = players.find((p) => p.id === me.playerId);
  const rank = players.findIndex((p) => p.id === me.playerId) + 1;

  return (
    <div className="page player">
      <header className="topbar">
        <Logo small />
        <div className="me">
          {me.name}
          {self && <strong> · {self.score} P.</strong>}
        </div>
      </header>

      {room.status === 'lobby' && (
        <div className="card center">
          <h2>Du bist drin! 🎯</h2>
          <p className="muted">Warte, bis der Admin das Spiel startet.</p>
          <ul className="names">
            {players.map((p) => (
              <li key={p.id} className={p.id === me.playerId ? 'me' : ''}>
                {p.name}
              </li>
            ))}
          </ul>
        </div>
      )}

      {room.status === 'playing' && (
        <Guess key={room.round} room={room} me={me} answeredAlready={self?.last_answered_round === room.round} />
      )}

      {room.status === 'reveal' && (
        <RoundResult room={room} self={self} rank={rank} players={players} me={me} />
      )}

      {room.status === 'finished' && (
        <div className="card center">
          <h2>Endergebnis</h2>
          <Podium players={players} />
          <p className="big-rank">
            Du bist <strong>Platz {rank}</strong> mit {self?.score ?? 0} Punkten
          </p>
          <Leaderboard players={players} highlightId={me.playerId} />
          <button className="btn" onClick={leave}>
            Neues Spiel beitreten
          </button>
        </div>
      )}

      {room.status !== 'finished' && (
        <p className="center small muted">
          Runde {room.round}/{room.total_rounds} · Raum {room.code} ·{' '}
          <button className="linkbtn" onClick={() => confirm('Raum verlassen?') && leave()}>
            verlassen
          </button>
        </p>
      )}
    </div>
  );
}

function Join({ initialCode, onJoined }) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [name, setName] = useState(() => localStorage.getItem('wq-name') || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function join(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await rpc('join_room', { p_code: code, p_name: name });
      const row = Array.isArray(data) ? data[0] : data;
      localStorage.setItem('wq-name', name.trim());
      onJoined({ playerId: row.player_id, roomId: row.room_id, code: code.trim().toUpperCase(), name: name.trim() });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <Logo />
      <form className="card" onSubmit={join}>
        <h2>Mitspielen</h2>
        <p className="muted">Erkenne die Walk-on-Songs der Darts-Profis. Je schneller, desto mehr Punkte.</p>
        <label className="field">
          Raum-Code
          <input
            className="input code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))}
            placeholder="ABCD"
            autoCapitalize="characters"
            autoComplete="off"
            inputMode="text"
          />
        </label>
        <label className="field">
          Dein Name
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 20))}
            placeholder="z. B. The Power"
            autoComplete="nickname"
          />
        </label>
        <button className="btn primary big" disabled={busy || code.length !== 4 || !name.trim()}>
          Beitreten
        </button>
        {error && <p className="error">{error}</p>}
      </form>
      <p className="center small muted">
        Du bist der Admin? <a href="/host">Hier Spiel erstellen</a>
      </p>
    </div>
  );
}

function Guess({ room, me, answeredAlready }) {
  const startRef = useRef(Date.now());
  const left = useCountdown(startRef.current, room.round_duration);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null);
  const [sent, setSent] = useState(answeredAlready ? 'unknown' : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const search = useMixedSearch(query);
  const results = search.items;

  useEffect(() => {
    if (answeredAlready && !sent) setSent('unknown');
  }, [answeredAlready, sent]);

  async function submit() {
    if (!picked) return;
    setBusy(true);
    setError('');
    try {
      if (picked.songId) {
        await rpc('submit_answer', { p_player: me.playerId, p_song: picked.songId });
      } else {
        await rpc('submit_other_answer', { p_player: me.playerId, p_label: `${picked.title} – ${picked.artist}` });
      }
      setSent(picked);
      try {
        sessionStorage.setItem(`wq-guess-${room.id}-${room.round}`, JSON.stringify({ title: picked.title, artist: picked.artist }));
      } catch {
        /* ignore */
      }
    } catch (e) {
      setError(e.message);
      if (/schon geantwortet/i.test(e.message)) setSent('unknown');
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    let guess = sent !== 'unknown' ? sent : null;
    if (!guess) {
      try {
        guess = JSON.parse(sessionStorage.getItem(`wq-guess-${room.id}-${room.round}`)) || null;
      } catch {
        guess = null;
      }
    }
    return (
      <div className="card center">
        <TimerRing left={left} total={room.round_duration} size={100} />
        <h2>Antwort abgegeben</h2>
        {guess && (
          <p className="guess">
            „{guess.title}“ <span className="muted">– {guess.artist}</span>
          </p>
        )}
        <p className="muted">Warte auf die Auflösung …</p>
      </div>
    );
  }

  return (
    <div className="card guessing">
      <div className="guess-head">
        <TimerRing left={left} total={room.round_duration} size={72} />
        <div>
          <h2>Welcher Song läuft?</h2>
          <p className="muted small">Titel oder Interpret eintippen</p>
        </div>
      </div>
      <input
        className="input search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPicked(null);
        }}
        placeholder="Suchen …"
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        spellCheck="false"
        enterKeyHint="search"
      />
      <ul className="results">
        {results.map((s) => (
          <li key={s.key}>
            <button className={picked?.key === s.key ? 'result on' : 'result'} onClick={() => setPicked(s)}>
              <strong>{s.title}</strong>
              <span>{s.artist}</span>
            </button>
          </li>
        ))}
        {query.trim().length > 0 && query.trim().length < 3 && <li className="muted small">Mindestens 3 Zeichen eingeben …</li>}
        {search.loading && results.length === 0 && <li className="muted small">Suche …</li>}
        {!search.loading && query.trim().length >= 3 && results.length === 0 && (
          <li className="muted small">Nichts gefunden – anders schreiben?</li>
        )}
      </ul>
      <button className="btn primary big sticky" disabled={!picked || busy || left === 0} onClick={submit}>
        {picked ? `„${picked.title}“ abschicken` : 'Song auswählen'}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function RoundResult({ room, self, rank, players, me }) {
  const song = room.revealed_song_id ? songById.get(room.revealed_song_id) : null;
  const correct = self?.last_round_correct;
  return (
    <div className="card center">
      <div className={`verdict ${correct ? 'ok' : 'no'}`}>
        {correct ? `Richtig! +${self.last_round_points}` : correct === false ? 'Leider falsch' : 'Keine Antwort'}
      </div>
      {song && (
        <div className="reveal small">
          <h1>{song.title}</h1>
          <p className="artist">{song.artist}</p>
          <p className="walkers">
            🎯 Walk-on von <strong>{song.players.join(', ')}</strong>
          </p>
          <a className="btn spotify small" href={song.spotify_url} target="_blank" rel="noreferrer">
            In Spotify anhören
          </a>
        </div>
      )}
      <p className="big-rank">
        Platz <strong>{rank}</strong> von {players.length}
      </p>
      <Leaderboard players={players} highlightId={me.playerId} showRound limit={10} />
    </div>
  );
}
