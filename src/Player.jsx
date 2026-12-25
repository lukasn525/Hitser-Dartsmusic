import { useCallback, useEffect, useRef, useState } from 'react';
import { rpc, watchRoom } from './supabase.js';
import { findGameSong, norm, scoreText, scoreGameSongs, songById } from './songs.js';

const searchCache = new Map();

// Spielsong-Treffer und allgemeine Suchtreffer gemischt und einheitlich sortiert,
// damit man den Spielsongs in der Liste nicht ansieht, dass sie welche sind.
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
      const MAX = 8;
      const items = new Map();
      const add = (key, item) => {
        const prev = items.get(key);
        if (!prev || item.rank > prev.rank) items.set(key, { ...prev, ...item, key });
      };
      // 1) Treffer der allgemeinen Suche (Spielsongs darin werden erkannt und zusammengeführt)
      const ranks = external.map((r) => r.rank || 0).sort((a, b) => a - b);
      // Spielsongs ohne eigenen Treffer bekommen eine wechselnde Position zwischen den anderen
      const placeRank = (id) => (ranks.length ? ranks[(id * 7 + q.length) % ranks.length] - 1 : 0);
      for (const r of external) {
        const song = findGameSong(r.title, r.artist);
        if (song) add(`w${song.id}`, { title: song.title, artist: song.artist, songId: song.id, rank: r.rank || 0 });
        else add(`x${norm(r.title)}|${norm(r.artist)}`, { title: r.title, artist: r.artist, songId: null, rank: r.rank || 0 });
      }
      // 2) passende Spielsongs sind IMMER dabei (auch bei Tippfehlern)
      const gameHits = scoreGameSongs(q).slice(0, 4);
      for (const { song } of gameHits) {
        if (!items.has(`w${song.id}`)) add(`w${song.id}`, { title: song.title, artist: song.artist, songId: song.id, rank: placeRank(song.id) });
      }
      // 3) alle gleich behandeln: nach Passgenauigkeit, dann Bekanntheit
      const all = [...items.values()].map((it) => ({ it, s: scoreText(q, it.title, it.artist) }));
      let scored = all.filter((x) => x.s > 0 || x.it.songId);
      // bei Tippfehlern passt unsere Wertung evtl. nicht – dann Deezers Treffer trotzdem zeigen,
      // damit die Spielsongs nicht alleine dastehen
      if (scored.filter((x) => !x.it.songId).length < 3) {
        const extra = all.filter((x) => x.s === 0 && !x.it.songId).sort((a, b) => b.it.rank - a.it.rank).slice(0, 4);
        scored = [...scored, ...extra];
      }
      scored.sort((a, b) => b.s - a.s || b.it.rank - a.it.rank);
      // auf MAX kürzen, ohne passende Spielsongs zu verlieren
      const keepGame = scored.filter((x) => x.it.songId).slice(0, 4);
      const others = scored.filter((x) => !x.it.songId).slice(0, Math.max(0, MAX - keepGame.length));
      return [...keepGame, ...others]
        .sort((a, b) => b.s - a.s || b.it.rank - a.it.rank)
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
        /* nur Spielsong-Treffer zeigen */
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
import {
  AVATARS,
  AnsweredStrip,
  BackBar,
  CountUpYear,
  GameMenu,
  Rules,
  Sheet,
  Dock,
  Icon,
  LiveTable,
  Logo,
  Podium,
  SnowBurst,
  SongHead,
  TimerRing,
  YearWheel,
  useCountdown,
  usePausedStart,
  useCover,
} from './components.jsx';
import { UpdateBanner, useUpdateCheck } from './useUpdateCheck.jsx';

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

export default function Player({ initialCode = '', fresh = false, onMenu }) {
  const urlCode = initialCode;
  const [menu, setMenu] = useState(false);
  const [rules, setRules] = useState(false);
  const [me, setMe] = useState(() => {
    if (fresh) return null;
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
          onMenu();
          return;
        }
        setRoom(r);
      },
      onPlayers: setPlayers,
    });
  }, [me?.roomId]);

  const outdated = useUpdateCheck(!room || room.status !== 'playing');

  if (!me) return <Join initialCode={urlCode} onBack={onMenu} onJoined={(s) => (save(s), setMe(s))} />;

  // Zurück ins Startmenü und Sitzung vergessen (nach Spielende oder Aussteigen)
  const leave = () => {
    save(null);
    onMenu();
  };

  async function quit() {
    try {
      await rpc('leave_room', { p_player: me.playerId });
    } catch {
      /* Raum evtl. schon weg – trotzdem raus */
    }
    leave();
  }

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
      <UpdateBanner show={outdated} />
      <header className="topbar">
        <Logo small />
        <div className="topbar-right">
          <div className="me">
            {me.name}
            {self && <strong> · {self.score} P.</strong>}
          </div>
          <button className="iconbtn round" onClick={() => setMenu(true)} aria-label="Menü">
            <Icon name="menu" />
          </button>
        </div>
      </header>

      <GameMenu
        open={menu}
        onClose={() => setMenu(false)}
        info={`Raum ${room.code}${room.status === 'playing' || room.status === 'reveal' ? ` · Runde ${room.round}/${room.total_rounds}` : ''}`}
        onRules={() => (setMenu(false), setRules(true))}
        onLater={() => (setMenu(false), onMenu())}
        danger={
          room.status === 'finished'
            ? null
            : {
                label: 'Aus dem Spiel aussteigen',
                cta: 'Ja, aussteigen',
                confirm: 'Wirklich aussteigen? Du verschwindest aus der Tabelle. Mit demselben Namen kannst du später wieder einsteigen.',
                action: quit,
              }
        }
      />
      <Sheet open={rules} onClose={() => setRules(false)} title="So geht's">
        <Rules />
      </Sheet>

      {room.status === 'lobby' && (
        <div className="card center">
          <h2>Du bist drin! ⛷️</h2>
          <p className="muted">Warte, bis der Admin das Spiel startet.</p>
          <ul className="names">
            {players.map((p) => (
              <li key={p.id} className={p.id === me.playerId ? 'me' : ''}>
                {p.avatar || '⛷️'} {p.name}
              </li>
            ))}
          </ul>
        </div>
      )}

      {room.status === 'playing' && (
        <Guess key={room.round} room={room} me={me} self={self} players={players} />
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
          <LiveTable players={players} highlightId={me.playerId} showRound={false} showJokers={room.year_mode !== 'exact'} />
          <Dock>
            <button className="btn primary big" onClick={leave}>
              Zum Startmenü
            </button>
          </Dock>
        </div>
      )}

      {room.status !== 'finished' && (
        <p className="center small muted">
          {room.status === 'lobby' ? `Raum ${room.code}` : `Runde ${room.round}/${room.total_rounds} · Raum ${room.code}`}
        </p>
      )}
    </div>
  );
}

function Join({ initialCode, onBack, onJoined }) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [name, setName] = useState(() => localStorage.getItem('wq-name') || '');
  const [avatar, setAvatar] = useState(() => localStorage.getItem('wq-avatar') || AVATARS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function join(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await rpc('join_room', { p_code: code, p_name: name, p_avatar: avatar });
      const row = Array.isArray(data) ? data[0] : data;
      localStorage.setItem('wq-name', name.trim());
      localStorage.setItem('wq-avatar', avatar);
      onJoined({ playerId: row.player_id, roomId: row.room_id, code: code.trim().toUpperCase(), name: name.trim() });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <BackBar onBack={onBack} />
      <form className="card" onSubmit={join}>
        <h2>Mitspielen</h2>
        <p className="muted">Erkenne die Hits von Hütte bis Charts. Erst den Song raten, dann das Jahr, in dem er erschienen ist – je schneller, desto mehr Punkte.</p>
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
            placeholder="z. B. Pistensau"
            autoComplete="nickname"
          />
        </label>
        <div className="field">
          Dein Avatar
          <div className="avatars">
            {AVATARS.map((a) => (
              <button
                type="button"
                key={a}
                className={avatar === a ? 'avatar on' : 'avatar'}
                onClick={() => setAvatar(a)}
                aria-label={`Avatar ${a}`}
              >
                {a}
              </button>
            ))}
          </div>
        </div>
        <button className="btn primary big" disabled={busy || code.length !== 4 || !name.trim()}>
          Beitreten
        </button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}

const PLAYER_SECONDS = 15;
const guessKey = (room) => `wq-guess-${room.id}-${room.round}`;
const loadGuess = (room) => {
  try {
    return JSON.parse(sessionStorage.getItem(guessKey(room))) || {};
  } catch {
    return {};
  }
};
const saveGuess = (room, patch) => {
  try {
    sessionStorage.setItem(guessKey(room), JSON.stringify({ ...loadGuess(room), ...patch }));
  } catch {
    /* ignore */
  }
};

// Eine Runde aus Spielersicht: 1) Song raten  2) Erscheinungsjahr raten (eigene 15 s)  3) warten
// Rundenstart laut Server; bei unplausibler Handy-Uhr lokal ab jetzt zählen
function roundStartMs(room) {
  const now = Date.now();
  const s = Date.parse(room.round_started_at);
  if (!s || s > now + 3000 || now - s > (room.round_duration + 20) * 1000) return now;
  return Math.min(s, now);
}

function Guess({ room, me, self, players }) {
  const startRef = useRef(roundStartMs(room));
  const songPaused = room.phase === 'song' && !!room.paused_at;
  const [songStart, songPausedAt] = usePausedStart(startRef.current, songPaused);
  const songLeft = useCountdown(songStart, room.round_duration, songPausedAt);
  const songDone = self?.last_answered_round === room.round;
  const playerDone = self?.last_player_round === room.round;
  const [localSongDone, setLocalSongDone] = useState(false);
  const [localPlayerDone, setLocalPlayerDone] = useState(false);
  const finishSong = useCallback(() => setLocalSongDone(true), []);
  const finishPlayer = useCallback(() => setLocalPlayerDone(true), []);

  // Phase 2: alle gemeinsam bei der Jahr-Frage
  if (room.phase === 'player') {
    if (playerDone || localPlayerDone)
      return (
        <Waiting
          room={room}
          text="Warte auf die Auflösung …"
          players={players}
          isDone={(p) => p.last_player_round === room.round}
        />
      );
    return <YearQuestion room={room} me={me} jokersLeft={self?.jokers_left ?? 0} onDone={finishPlayer} />;
  }
  // Zwischenschritt: Song ist aufgelöst, gleich kommt die Jahr-Frage
  if (room.phase === 'song_reveal') {
    const song = room.revealed_song_id ? songById.get(room.revealed_song_id) : null;
    return <SongRevealCard song={song} ok={self?.last_round_correct} points={self?.last_round_points} />;
  }
  // Phase 1: Song raten, danach auf die anderen warten
  if (songDone || localSongDone || songLeft === 0) {
    return (
      <Waiting
        room={room}
        title={songLeft === 0 && !songDone && !localSongDone ? 'Zeit ist um' : 'Antwort abgegeben'}
        text="Gleich löst der Admin den Song auf …"
        players={players}
        isDone={(p) => p.last_answered_round === room.round}
      />
    );
  }
  return <SongQuestion room={room} me={me} left={songLeft} paused={songPaused} onDone={finishSong} />;
}

function SongQuestion({ room, me, left, paused, onDone }) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const search = useMixedSearch(query);
  const results = search.items;

  async function send(item) {
    setBusy(true);
    setError('');
    try {
      if (item?.songId) {
        await rpc('submit_answer', { p_player: me.playerId, p_song: item.songId });
      } else if (item) {
        await rpc('submit_other_answer', { p_player: me.playerId, p_label: `${item.title} – ${item.artist}` });
      } else {
        await rpc('submit_other_answer', { p_player: me.playerId, p_label: '(übersprungen)' });
      }
      saveGuess(room, { song: item ? { title: item.title, artist: item.artist } : null });
      onDone();
    } catch (e) {
      if (/schon geantwortet|abgelaufen/i.test(e.message)) onDone();
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card guessing">
      <div className="guess-head">
        <TimerRing left={left} total={room.round_duration} size={72} paused={paused} />
        <div>
          <h2>Welcher Song läuft?</h2>
          <p className="muted small">
            {paused ? <span className="pause-note">⏸ Pause – Zeit angehalten</span> : 'Richtig = so viele Punkte wie Sekunden übrig'}
          </p>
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
      <div className="sticky stack">
        <button className="btn primary big" disabled={!picked || busy || left === 0} onClick={() => send(picked)}>
          {picked ? `„${picked.title}“ abschicken` : 'Song auswählen'}
        </button>
        <button className="linkbtn center-self" disabled={busy} onClick={() => send(null)}>
          Weiß ich nicht
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function YearQuestion({ room, me, jokersLeft, onDone }) {
  const exact = room.year_mode === 'exact';
  const [wheelYear, setWheelYear] = useState(1995);
  const [options, setOptions] = useState(null);
  const [jokerUsed, setJokerUsed] = useState(false);
  const [jokers, setJokers] = useState(jokersLeft);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [startedAt, setStartedAt] = useState(null);
  const yearPaused = room.phase === 'player' && !!room.paused_at;
  const [yearStart, yearPausedAt] = usePausedStart(startedAt, yearPaused);
  const left = useCountdown(yearStart, PLAYER_SECONDS, yearPausedAt);

  // Jahre holen (beim Eintippen nur Zeit/Joker); Timer läuft ab Start der gemeinsamen Jahr-Phase
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (let i = 0; i < 6 && !cancelled; i++) {
        try {
          const data = await rpc('get_player_options', { p_player: me.playerId });
          const row = Array.isArray(data) ? data[0] : data;
          if (cancelled) return;
          const now = Date.now();
          const s = Date.parse(room.player_phase_started_at);
          // Serverzeit nutzen, bei unplausibler Handy-Uhr ab jetzt zählen
          setStartedAt(s && s <= now + 3000 && now - s < (PLAYER_SECONDS + 5) * 1000 ? Math.min(s, now) : now);
          setJokers(row.jokers_left);
          setJokerUsed(row.joker_used);
          const saved = loadGuess(room).jokerOptions;
          setOptions(row.joker_used && saved ? saved : row.options);
          return;
        } catch (e) {
          if (!/Erst den Song/i.test(e.message)) {
            setError(e.message);
            return;
          }
          await new Promise((r) => setTimeout(r, 600));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.playerId, room.id, room.round]);

  async function joker() {
    setBusy(true);
    setError('');
    try {
      const remaining = await rpc('use_joker', { p_player: me.playerId });
      setOptions((opts) => opts.filter((o) => remaining.includes(o)));
      saveGuess(room, { jokerOptions: remaining });
      setJokerUsed(true);
      setJokers((j) => j - 1);
      if (picked && !remaining.includes(picked)) setPicked(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    const answer = exact ? String(wheelYear) : picked;
    if (!answer) return;
    setBusy(true);
    setError('');
    try {
      await rpc('submit_player_answer', { p_player: me.playerId, p_name: answer });
      saveGuess(room, { year: answer });
      onDone();
    } catch (e) {
      if (/schon geantwortet|abgelaufen/i.test(e.message)) onDone();
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (startedAt && left === 0) {
      const t = setTimeout(onDone, 1500);
      return () => clearTimeout(t);
    }
  }, [left, startedAt, onDone]);

  return (
    <div className="card guessing">
      <div className="guess-head">
        <TimerRing left={startedAt ? left : PLAYER_SECONDS} total={PLAYER_SECONDS} size={72} paused={yearPaused} />
        <div>
          <h2>Aus welchem Jahr?</h2>
          <p className="muted small">
            {yearPaused ? (
              <span className="pause-note">⏸ Pause – Zeit angehalten</span>
            ) : exact ? (
              'Exakt = 15 Punkte, pro Jahr daneben 3 weniger'
            ) : (
              'Richtig = so viele Punkte wie Sekunden übrig'
            )}
          </p>
        </div>
      </div>
      {!startedAt ? (
        <p className="muted">{error || 'Lade Frage …'}</p>
      ) : exact ? (
        <>
          <YearWheel value={wheelYear} onChange={setWheelYear} />
          <Dock>
            <button className="btn primary big" disabled={busy || left === 0} onClick={submit}>
              {wheelYear} abschicken
            </button>
          </Dock>
        </>
      ) : (
        <>
          <div className="options">
            {(options || []).map((year) => (
              <button key={year} className={picked === year ? 'option year on' : 'option year'} onClick={() => setPicked(year)}>
                {year}
              </button>
            ))}
          </div>
          <button className="btn joker" disabled={busy || jokerUsed || jokers <= 0 || left === 0} onClick={joker}>
            50:50-Joker {jokerUsed ? '(eingesetzt)' : `(${jokers} übrig)`}
          </button>
          <Dock>
            <button className="btn primary big" disabled={!picked || busy || left === 0} onClick={submit}>
              {picked ? `${picked} abschicken` : 'Jahr auswählen'}
            </button>
          </Dock>
        </>
      )}
      {startedAt && error && <p className="error">{error}</p>}
    </div>
  );
}

function Waiting({ room, title = 'Antworten abgegeben', text, players = [], isDone }) {
  const g = loadGuess(room);
  const done = isDone ? players.filter(isDone).length : 0;
  return (
    <div className="card center">
      <h2>{title}</h2>
      {g.song && (
        <p className="guess">
          🎵 „{g.song.title}“ <span className="muted">– {g.song.artist}</span>
        </p>
      )}
      {g.year && <p className="guess">📅 {g.year}</p>}
      <p className="muted">{text}</p>
      {isDone && players.length > 1 && (
        <>
          <p className="small muted">
            {done} von {players.length} haben getippt
          </p>
          <AnsweredStrip players={players} isDone={isDone} />
        </>
      )}
    </div>
  );
}

function SongRevealCard({ song, ok, points }) {
  const cover = useCover(song);
  return (
    <div className="card center">
      <SnowBurst show={!!ok} />
      <p className="phase">Der Song war</p>
      {song && <SongHead song={song} cover={cover} />}
      <div className={`verdict ${ok ? 'ok' : 'no'}`}>
        {ok ? `Richtig! +${points}` : ok === false ? 'Leider falsch' : 'Keine Antwort'}
      </div>
      <p className="muted small">Gleich kommt die Frage: Aus welchem Jahr ist der Song?</p>
    </div>
  );
}

function RoundResult({ room, self, rank, players, me }) {
  const song = room.revealed_song_id ? songById.get(room.revealed_song_id) : null;
  const songOk = self?.last_round_correct;
  const yearOk = self?.last_round_player_correct;
  const myYear = loadGuess(room).year;
  const pts = self?.last_round_points ?? 0;
  const cover = useCover(song);
  return (
    <>
      <div className="card center">
        <SnowBurst show={!!yearOk} />
        {song && <SongHead song={song} cover={cover} />}
        {song && (
          <div className="year-hero">
            <CountUpYear year={song.year} />
          </div>
        )}
        {myYear && !yearOk && <p className="muted small">Dein Tipp: {myYear}</p>}
        <div className="tally">
          <span className={`pts ${pts > 0 ? 'ok' : ''}`}>{pts > 0 ? `+${pts}` : '0'} P.</span>
          <span className={`tag ${songOk ? 'ok' : ''}`}>{songOk ? '✓' : '✗'} Song</span>
          <span className={`tag ${yearOk ? 'ok' : ''}`}>{yearOk ? '✓' : '✗'} Jahr</span>
        </div>
        {song && (
          <a className="textlink" href={song.spotify_url} target="_blank" rel="noreferrer">
            In Spotify anhören <Icon name="external" size={15} />
          </a>
        )}
      </div>
      <div className="card">
        <div className="table-head">
          <h2>Platz {rank}</h2>
          <span className="muted small">
            von {players.length} · nach Runde {room.round}
          </span>
        </div>
        <LiveTable players={players} highlightId={me.playerId} showJokers={room.year_mode !== 'exact'} />
      </div>
    </>
  );
}
