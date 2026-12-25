import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { fetchHiddenSongIds, fetchPlayers, rpc, watchRoom } from './supabase.js';
import { songs, songById, shuffle, matchLocalFiles, norm } from './songs.js';
import { AnsweredStrip, BackBar, CountUpYear, Dock, GameMenu, Icon, LiveTable, Logo, Podium, Rules, Sheet, SongHead, TimerRing, useCountdown, usePausedStart } from './components.jsx';
import { UpdateBanner, useUpdateCheck } from './useUpdateCheck.jsx';

const STORE = 'wq-host';
const PLAYER_SECONDS = 15; // eigene Zeit für die Jahr-Frage
const loadSession = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || null;
  } catch {
    return null;
  }
};
const saveSession = (s) => {
  try {
    if (s) localStorage.setItem(STORE, JSON.stringify(s));
    else localStorage.removeItem(STORE);
  } catch {
    /* privater Modus */
  }
};

// Song-Rotation: noch nie gespielte Songs zuerst (gemischt), danach die am längsten
// nicht gespielten. Gerade gespielte Songs landen ganz hinten.
async function loadHistory() {
  try {
    const rows = (await rpc('song_history', {})) || [];
    return new Map(rows.map((r) => [r.song_id, Date.parse(r.last_played)]));
  } catch {
    return new Map();
  }
}

async function buildDeck() {
  const [history, hidden] = await Promise.all([loadHistory(), fetchHiddenSongIds().catch(() => new Set())]);
  const pool = songs.filter((x) => !hidden.has(x.id));
  const fresh = shuffle(pool.filter((x) => !history.has(x.id)).map((x) => x.id));
  const old = shuffle(pool.filter((x) => history.has(x.id)).map((x) => x.id)).sort(
    (a, b) => history.get(a) - history.get(b)
  );
  return [...fresh, ...old];
}

export default function Host({ onMenu }) {
  const [menu, setMenu] = useState(false);
  const [rules, setRules] = useState(false);
  const [session, setSession] = useState(loadSession);
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rounds, setRounds] = useState(10);
  const [duration, setDuration] = useState(30);
  const [yearMode, setYearMode] = useState('choice');

  const [localFiles, setLocalFiles] = useState(() => new Map());
  const [prepared, setPrepared] = useState(null); // { songId, status, src, artwork, appleUrl, source }
  const [currentSongId, setCurrentSongId] = useState(null);
  const [roundStart, setRoundStart] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);

  const audioRef = useRef(null);
  const cacheRef = useRef(new Map()); // songId -> preview-Info
  const objectUrls = useRef(new Map());
  const revealingRef = useRef(false);
  const phaseRef = useRef(false);
  const [playerPhaseStart, setPlayerPhaseStart] = useState(null);

  const update = useCallback((patch) => {
    setSession((s) => {
      const next = s ? { ...s, ...patch } : null;
      saveSession(next);
      return next;
    });
  }, []);

  // Ausgeblendete Songs zwischen den Runden aus dem restlichen Stapel nehmen
  const [hidden, setHidden] = useState(() => new Set());
  useEffect(() => {
    if (!session?.roomId || !room || room.status === 'playing' || room.status === 'finished') return;
    let off = false;
    fetchHiddenSongIds()
      .then((h) => {
        if (off) return;
        setHidden(h);
        setSession((s) => {
          if (!s?.deck) return s;
          const pos = s.pos ?? 0;
          if (!s.deck.slice(pos).some((id) => h.has(id))) return s;
          const next = { ...s, deck: [...s.deck.slice(0, pos), ...s.deck.slice(pos).filter((id) => !h.has(id))] };
          saveSession(next);
          return next;
        });
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [session?.roomId, room?.status, room?.round]);

  // Raum beobachten
  useEffect(() => {
    if (!session?.roomId) return;
    return watchRoom(session.roomId, {
      onRoom: (r) => {
        if (!r) {
          setError('Der gespeicherte Raum existiert nicht mehr.');
          return;
        }
        setRoom(r);
      },
      onPlayers: setPlayers,
    });
  }, [session?.roomId]);

  // Nach Reload: laufende Runde wiederherstellen
  useEffect(() => {
    if (!room) return;
    if (room.status === 'playing' && !roundStart && room.round_started_at) {
      setRoundStart(new Date(room.round_started_at).getTime());
      if (session?.current) setCurrentSongId(session.current);
    }
    if (room.status === 'playing' && room.phase === 'player' && !playerPhaseStart && room.player_phase_started_at) {
      phaseRef.current = true;
      setPlayerPhaseStart(Math.min(Date.now(), new Date(room.player_phase_started_at).getTime()));
    }
    if ((room.status === 'reveal' || room.status === 'finished') && !currentSongId && room.revealed_song_id) {
      setCurrentSongId(room.revealed_song_id);
    }
  }, [room, roundStart, playerPhaseStart, currentSongId, session?.current]);

  // ---------- Audio vorbereiten ----------
  const resolveAudio = useCallback(
    async (songId) => {
      const song = songById.get(songId);
      const file = localFiles.get(songId);
      if (file) {
        if (!objectUrls.current.has(songId)) objectUrls.current.set(songId, URL.createObjectURL(file));
        return { songId, status: 'ready', source: 'local', src: objectUrls.current.get(songId) };
      }
      if (cacheRef.current.has(songId)) return cacheRef.current.get(songId);
      const url = `/api/preview?${new URLSearchParams({ title: song.title, artist: song.artist })}`;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const data = await (await fetch(url)).json();
          if (data.retry) throw new Error('temporär');
          const info = data.previewUrl
            ? { songId, status: 'ready', source: 'preview', src: data.previewUrl, artwork: data.artworkUrl, appleUrl: data.appleUrl }
            : { songId, status: 'none' };
          cacheRef.current.set(songId, info);
          return info;
        } catch {
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      return { songId, status: 'none' };
    },
    [localFiles]
  );

  const prepare = useCallback(
    async (songId) => {
      if (!songId) return;
      setPrepared({ songId, status: 'loading' });
      const info = await resolveAudio(songId);
      setPrepared((p) => (p?.songId === songId ? info : p));
      // nur vorladen (eigenes Audio-Objekt) – der laufende Song bleibt unangetastet
      if (info.status === 'ready' && info.source === 'preview') {
        const pre = new Audio();
        pre.preload = 'auto';
        pre.src = info.src;
        preloadRef.current = pre;
      }
    },
    [resolveAudio]
  );

  const preloadRef = useRef(null);

  const nextSongId = session?.deck?.[session.pos ?? 0];

  // nächsten Song vorladen, sobald man in Lobby/Auflösung ist
  useEffect(() => {
    if (!room || !nextSongId) return;
    if ((room.status === 'lobby' || room.status === 'reveal') && prepared?.songId !== nextSongId) {
      prepare(nextSongId);
    }
  }, [room?.status, nextSongId, prepare, prepared?.songId, room]);

  // lokale Dateien geändert -> neu vorbereiten
  useEffect(() => {
    if (nextSongId && room && room.status !== 'playing') prepare(nextSongId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localFiles]);

  // ---------- Aktionen ----------
  async function createGame() {
    setBusy(true);
    setError('');
    try {
      const data = await rpc('create_room', { p_total_rounds: rounds, p_duration: duration, p_year_mode: yearMode });
      const row = Array.isArray(data) ? data[0] : data;
      const s = {
        roomId: row.room_id,
        code: row.code,
        secret: row.host_secret,
        deck: await buildDeck(),
        pos: 0,
      };
      saveSession(s);
      setSession(s);
      setRoom(null);
      setPlayers([]);
      setCurrentSongId(null);
      setRoundStart(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function playAudio() {
    const a = audioRef.current;
    if (!a || !a.src) return;
    try {
      await a.play();
      setNeedsTap(false);
    } catch {
      setNeedsTap(true);
    }
  }

  async function startRound() {
    if (!session || !nextSongId) return;
    setBusy(true);
    setError('');
    revealingRef.current = false;
    phaseRef.current = false;
    setPlayerPhaseStart(null);
    const songId = nextSongId;
    let info = prepared?.songId === songId && prepared.status !== 'loading' ? prepared : null;

    const a = audioRef.current;
    if (info?.status === 'ready') {
      if (a.src !== info.src) a.src = info.src;
      a.currentTime = 0;
      playAudio(); // direkt im Klick starten (Autoplay-Regeln)
    } else {
      a.pause();
    }

    try {
      await rpc('start_round', { p_room: session.roomId, p_secret: session.secret, p_song: songId });
      // sofort lokal auf "läuft" schalten, damit nicht schon der nächste Song vorbereitet wird
      setRoom((r) =>
        r ? { ...r, status: 'playing', phase: 'song', player_phase_started_at: null, paused_at: null, round: r.round + 1, revealed_song_id: null } : r
      );
      setCurrentSongId(songId);
      setRoundStart(Date.now());
      update({ pos: (session.pos ?? 0) + 1, current: songId, played: [...(session.played || []), songId] });
      if (!info) {
        info = await resolveAudio(songId);
        setPrepared(info);
        if (info.status === 'ready') {
          a.src = info.src;
          a.currentTime = 0;
          playAudio();
        }
      }
    } catch (e) {
      a.pause();
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const reveal = useCallback(async () => {
    if (!session || revealingRef.current) return;
    revealingRef.current = true;
    try {
      await rpc('reveal_round', { p_room: session.roomId, p_secret: session.secret });
    } catch (e) {
      revealingRef.current = false;
      setError(e.message);
    }
  }, [session]);

  async function finish() {
    try {
      audioRef.current?.pause();
      await rpc('finish_game', { p_room: session.roomId, p_secret: session.secret });
    } catch (e) {
      setError(e.message);
    }
  }

  function skipNext() {
    update({ pos: (session.pos ?? 0) + 1 });
  }

  function newGame() {
    audioRef.current?.pause();
    saveSession(null);
    setSession(null);
    setRoom(null);
    setPlayers([]);
    setPrepared(null);
    setCurrentSongId(null);
    setRoundStart(null);
    setError('');
  }

  // Spiel hinter sich lassen und zurück ins Startmenü (Sitzung wird vergessen)
  function toMenu() {
    newGame();
    onMenu();
  }

  function onFiles(e) {
    const files = e.target.files;
    if (!files?.length) return;
    setLocalFiles(matchLocalFiles(files));
  }

  // ---------- Runde: Timer & Auto-Auflösung ----------
  // Ablauf: Phase 1 Song raten (alle), Phase 2 gemeinsam Jahr-Frage (15 s, Song läuft nochmal)
  const duration_ = room?.round_duration ?? duration;
  const inPlayerPhase = room?.status === 'playing' && room?.phase === 'player';
  const inSongPhase = room?.status === 'playing' && room?.phase === 'song';
  const inSongReveal = room?.status === 'playing' && room?.phase === 'song_reveal';
  // Pause hält Song und Timer an (Server friert die Zeit für Punkte/Fristen ebenfalls ein)
  const paused = (inSongPhase || inPlayerPhase) && !!room?.paused_at;
  const [songStart, songPausedAt] = usePausedStart(inSongPhase ? roundStart : null, paused && inSongPhase);
  const [phaseStart, phasePausedAt] = usePausedStart(inPlayerPhase ? playerPhaseStart : null, paused && inPlayerPhase);
  const songLeft = useCountdown(songStart, duration_, songPausedAt);
  const playerLeft = useCountdown(phaseStart, PLAYER_SECONDS, phasePausedAt);
  const phaseLeft = inPlayerPhase ? playerLeft : songLeft;
  const answered = room ? players.filter((p) => p.last_answered_round === room.round).length : 0;
  const finished = room ? players.filter((p) => p.last_player_round === room.round).length : 0;

  const startPlayerPhase = useCallback(async () => {
    if (!session || phaseRef.current) return;
    phaseRef.current = true;
    try {
      await rpc('start_player_phase', { p_room: session.roomId, p_secret: session.secret });
      setRoom((r) => (r ? { ...r, phase: 'player', player_phase_started_at: new Date().toISOString(), paused_at: null } : r));
      setPlayerPhaseStart(Date.now());
      // Song für die Jahr-Frage nochmal von vorn
      const a = audioRef.current;
      if (a?.src) {
        a.currentTime = 0;
        a.play().catch(() => setNeedsTap(true));
      }
    } catch (e) {
      phaseRef.current = false;
      setError(e.message);
    }
  }, [session]);

  async function setPause(on) {
    if (!session) return;
    setRoom((r) => (r ? { ...r, paused_at: on ? new Date().toISOString() : null } : r));
    try {
      await rpc('set_pause', { p_room: session.roomId, p_secret: session.secret, p_paused: on });
    } catch (e) {
      setError(e.message);
    }
  }

  function togglePlay() {
    if (paused) {
      setPause(false);
      playAudio();
    } else if (playing) {
      audioRef.current.pause();
      if (inSongPhase || inPlayerPhase) setPause(true);
    } else {
      playAudio();
    }
  }

  function restart() {
    audioRef.current.currentTime = 0;
    if (paused) setPause(false);
    playAudio();
  }

  // Phase 1 endet NUR per Klick des Admins („Jahr-Frage starten“); bis dahin läuft der Song weiter
  const songPhaseDone = inSongPhase && (songLeft === 0 || (players.length > 0 && answered >= players.length));

  // Zwischenschritt: Song auflösen (Jahr bleibt geheim)
  const revealSong = useCallback(async () => {
    if (!session) return;
    try {
      await rpc('reveal_song', { p_room: session.roomId, p_secret: session.secret });
      setRoom((r) => (r ? { ...r, phase: 'song_reveal', revealed_song_id: currentSongId, paused_at: null } : r));
      setPlayers(await fetchPlayers(session.roomId)); // Ergebnisse sofort zeigen
    } catch (e) {
      setError(e.message);
    }
  }, [session, currentSongId]);

  // Phase 2 endet, wenn alle das Jahr getippt haben oder die 15 s um sind
  useEffect(() => {
    if (!inPlayerPhase || !playerPhaseStart) return;
    const everyone = players.length > 0 && finished >= players.length;
    if (playerLeft === 0 || everyone) reveal();
  }, [inPlayerPhase, playerPhaseStart, playerLeft, finished, players.length, reveal]);

  // neue Version? -> neu laden, sobald keine Runde läuft
  const outdated = useUpdateCheck(!session || !room || room.status !== 'playing');

  // ---------- Render ----------
  const audio = (
    <>
    <UpdateBanner show={outdated} />
    <audio
      ref={audioRef}
      preload="auto"
      onPlay={() => setPlaying(true)}
      onPause={() => setPlaying(false)}
      onEnded={() => setPlaying(false)}
    />
    </>
  );

  if (!session) {
    return (
      <div className="page host">
        {audio}
        <BackBar onBack={onMenu} />
        <div className="card">
          <h2>Neues Spiel</h2>
          <p className="muted">
            Dieses Gerät ist der Admin: Es spielt die Songs ab (am besten an der Box). Alle anderen raten am eigenen Handy.
          </p>
          <div className="field">
            Runden
            <div className="chips">
              {[5, 10, 15, 20, 30].map((n) => (
                <button key={n} className={rounds === n ? 'chip on' : 'chip'} onClick={() => setRounds(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            Zeit pro Song
            <div className="chips">
              {[20, 30, 45, 60].map((n) => (
                <button key={n} className={duration === n ? 'chip on' : 'chip'} onClick={() => setDuration(n)}>
                  {n} s
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            Jahr-Frage
            <div className="chips fill">
              <button className={yearMode === 'choice' ? 'chip on' : 'chip'} onClick={() => setYearMode('choice')}>
                4 Jahre zur Auswahl
              </button>
              <button className={yearMode === 'exact' ? 'chip on' : 'chip'} onClick={() => setYearMode('exact')}>
                Jahr eintippen
              </button>
            </div>
            <span className="hint">
              {yearMode === 'choice'
                ? 'Punkte = Restsekunden, mit zwei 50:50-Jokern pro Spieler'
                : '15 Punkte fürs exakte Jahr, pro Jahr daneben 3 weniger (ab 5 Jahren 0)'}
            </span>
          </div>
          <button className="btn primary big" disabled={busy} onClick={createGame}>
            Raum erstellen
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="page host">
        {audio}
        <Logo />
        <div className="card center">
          <p>{error || 'Lade Raum …'}</p>
          {error && (
            <button className="btn" onClick={toMenu}>
              Zum Startmenü
            </button>
          )}
        </div>
      </div>
    );
  }

  const song = currentSongId ? songById.get(currentSongId) : null;
  const artwork = prepared?.songId === currentSongId ? prepared.artwork : cacheRef.current.get(currentSongId)?.artwork;
  const joinUrl = `${window.location.origin}/?code=${room.code}`;
  const isLast = room.round >= room.total_rounds;

  return (
    <div className="page host wide">
      {audio}
      <header className="topbar">
        <Logo small />
        <div className="topbar-right">
          <div className="roomcode" title={room.year_mode === 'exact' ? 'Jahr eintippen' : 'Jahr-Auswahl'}>
            <strong>{room.code}</strong>
            {(room.status === 'playing' || room.status === 'reveal') && (
              <span>
                {room.round}/{room.total_rounds}
              </span>
            )}
          </div>
          <button className="iconbtn round" onClick={() => setMenu(true)} aria-label="Menü">
            <Icon name="menu" />
          </button>
        </div>
      </header>

      <GameMenu
        open={menu}
        onClose={() => setMenu(false)}
        info={`Du bist Admin von Raum ${room.code} · ${players.length} Mitspieler`}
        onRules={() => (setMenu(false), setRules(true))}
        onLater={() => {
          setMenu(false);
          audioRef.current?.pause();
          if (room.status === 'finished') toMenu();
          else onMenu();
        }}
        danger={
          room.status === 'finished'
            ? null
            : {
                label: 'Spiel für alle beenden',
                cta: 'Ja, für alle beenden',
                confirm: 'Die Runde wird abgebrochen und du kommst ins Startmenü. Die Mitspieler sehen den Endstand und kommen von dort ebenfalls ins Startmenü.',
                action: async () => {
                  await finish();
                  setMenu(false);
                  toMenu();
                },
              }
        }
      />
      <Sheet open={rules} onClose={() => setRules(false)} title="So geht's">
        <Rules />
      </Sheet>

      {error && <p className="error">{error}</p>}

      {room.status === 'lobby' && (
        <div className="grid2">
          <div className="card center">
            <h2>Beitreten</h2>
            <JoinQR url={joinUrl} />
            <p className="muted small">
              {window.location.host} · Code <strong>{room.code}</strong>
            </p>
          </div>
          <div className="card">
            <h2>Mitspieler ({players.length})</h2>
            {players.length === 0 ? (
              <p className="muted">Noch niemand da …</p>
            ) : (
              <ul className="names">
                {players.map((p) => (
                  <li key={p.id}>
                    {p.avatar || '⛷️'} {p.name}
                  </li>
                ))}
              </ul>
            )}
            <AudioSetup prepared={prepared} localFiles={localFiles} onFiles={onFiles} onSkip={skipNext} />
            <SongPlan session={session} room={room} hidden={hidden} onChange={update} />
          </div>
          <Dock>
            <button className="btn primary big" disabled={busy || players.length === 0} onClick={startRound}>
              {players.length === 0 ? 'Warte auf Mitspieler …' : `Spiel starten (${players.length})`}
            </button>
          </Dock>
        </div>
      )}

      {room.status === 'playing' && (
        <>
        <div className="card center stage" key={`${room.round}-${room.phase}`}>
          {inSongReveal && song ? (
            <>
              <p className="phase">Der Song war</p>
              <SongHead song={song} cover={artwork} />
              <ul className="songresults">
                {players.map((p) => (
                  <li key={p.id} className={p.last_round_correct ? 'ok' : 'no'}>
                    {p.avatar || '⛷️'} {p.name}
                    {p.last_round_correct ? <strong> +{p.last_round_points}</strong> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="phase">{inPlayerPhase ? 'Aus welchem Jahr ist der Song?' : 'Welcher Song läuft?'}</p>
              <TimerRing left={phaseLeft} total={inPlayerPhase ? PLAYER_SECONDS : duration_} size={150} paused={paused} />
              <p className="answered">
                {inPlayerPhase
                  ? `${finished} / ${players.length} haben das Jahr getippt`
                  : songPhaseDone
                    ? songLeft === 0 && answered < players.length
                      ? `Zeit um – ${answered} / ${players.length} haben den Song getippt`
                      : 'Alle haben den Song getippt ✓'
                    : `${answered} / ${players.length} haben den Song getippt`}
              </p>
              <AnsweredStrip
                big
                players={players}
                isDone={(p) => (inPlayerPhase ? p.last_player_round === room.round : p.last_answered_round === room.round)}
              />
            </>
          )}
          {prepared?.songId === currentSongId && prepared?.status === 'none' && !localFiles.get(currentSongId) && (
            <div className="notice">
              Keine Vorschau gefunden. Spiel den Song über Spotify ab:
              {song && (
                <a className="btn spotify" href={song.spotify_url} target="_blank" rel="noreferrer">
                  In Spotify öffnen
                </a>
              )}
            </div>
          )}
          {needsTap && (
            <button className="btn primary" onClick={playAudio}>
              <Icon name="play" /> Abspielen
            </button>
          )}
          <NowPlaying
            playing={playing}
            paused={paused}
            onToggle={togglePlay}
            onRestart={restart}
            spotifyUrl={song?.spotify_url}
          />
        </div>
        <Dock>
          {inSongReveal ? (
            <button className="btn big primary" onClick={startPlayerPhase}>
              Jahr-Frage starten
            </button>
          ) : inPlayerPhase ? (
            <button className="btn big" onClick={reveal}>
              Jetzt auflösen
            </button>
          ) : (
            <button className={`btn big ${songPhaseDone ? 'primary' : ''}`} onClick={revealSong}>
              Song auflösen
            </button>
          )}
        </Dock>
        </>
      )}

      {room.status === 'reveal' && song && (
        <>
        <div className="card center" key={`reveal-${room.round}`}>
          <SongHead song={song} cover={artwork} />
          <div className="year-hero">
            <CountUpYear year={song.year} />
          </div>
          <div className="np-mini">
            <button className="iconbtn round" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Abspielen'}>
              <Icon name={playing ? 'pause' : 'play'} />
            </button>
            <a className="textlink" href={song.spotify_url} target="_blank" rel="noreferrer">
              In Spotify öffnen <Icon name="external" size={15} />
            </a>
          </div>
        </div>
        <div className="card">
          <div className="table-head">
            <h2>Tabelle</h2>
            <span className="muted small">
              nach Runde {room.round} von {room.total_rounds}
            </span>
          </div>
          <LiveTable players={players} showJokers={room.year_mode !== 'exact'} />
          {!isLast && <AudioSetup prepared={prepared} localFiles={localFiles} onFiles={onFiles} onSkip={skipNext} compact />}
          {!isLast && <SongPlan session={session} room={room} hidden={hidden} onChange={update} />}
        </div>
        <Dock>
          {isLast ? (
            <button className="btn primary big" onClick={finish}>
              Endergebnis zeigen
            </button>
          ) : (
            <button className="btn primary big" disabled={busy} onClick={startRound}>
              Nächster Song
            </button>
          )}
        </Dock>
        </>
      )}

      {room.status === 'finished' && (
        <>
        <div className="card center">
          <h2>Endergebnis</h2>
          <Podium players={players} />
          <LiveTable players={players} showRound={false} showJokers={room.year_mode !== 'exact'} />
        </div>
        <Dock>
          <button className="btn primary big" onClick={toMenu}>
            Zum Startmenü
          </button>
        </Dock>
        </>
      )}

    </div>
  );
}

function JoinQR({ url }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#0b1a33', light: '#ffffff' } }).then(setSrc);
  }, [url]);
  return src ? <img className="qr" src={src} alt="QR-Code zum Beitreten" /> : <div className="qr" />;
}

function AudioSetup({ prepared, localFiles, onFiles, onSkip, compact }) {
  const status =
    !prepared || prepared.status === 'loading'
      ? 'Nächster Song wird geladen …'
      : prepared.status === 'ready'
        ? prepared.source === 'local'
          ? 'Nächster Song bereit (lokale Datei) ✓'
          : 'Nächster Song bereit (Vorschau) ✓'
        : 'Keine Vorschau für den nächsten Song – läuft dann über Spotify';
  return (
    <div className="audiosetup">
      <p className={`small ${prepared?.status === 'none' ? 'warn' : 'muted'}`}>{status}</p>
      <div className="row">
        <button className="btn small" onClick={onSkip}>
          Anderen Song nehmen
        </button>
        {!compact && (
          <label className="btn small">
            Lokale Musik laden
            <input type="file" accept="audio/*" multiple hidden onChange={onFiles} />
          </label>
        )}
      </div>
      {!compact && localFiles.size > 0 && (
        <p className="small muted">
          {localFiles.size} von {songs.length} Songs lokal gefunden – die werden statt der Vorschau gespielt.
        </p>
      )}
    </div>
  );
}

// Musikleiste: zeigt, ob die Box gerade spielt, plus Von vorn / Pause / Spotify
function NowPlaying({ playing, paused, onToggle, onRestart, spotifyUrl }) {
  const on = playing && !paused;
  return (
    <div className="nowplaying">
      <span className={`bars ${on ? 'on' : ''}`} aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="np-label">{paused ? 'Pausiert' : on ? 'Läuft' : 'Gestoppt'}</span>
      <div className="np-actions">
        <button className="iconbtn round" onClick={onRestart} aria-label="Von vorn" title="Von vorn">
          <Icon name="restart" />
        </button>
        <button className={`iconbtn round main ${on ? '' : 'idle'}`} onClick={onToggle} aria-label={on ? 'Pause' : 'Weiter'}>
          <Icon name={on ? 'pause' : 'play'} size={22} />
        </button>
        {spotifyUrl && (
          <a className="iconbtn round" href={spotifyUrl} target="_blank" rel="noreferrer" aria-label="In Spotify öffnen" title="Spotify (zeigt den Titel!)">
            <Icon name="external" />
          </a>
        )}
      </div>
    </div>
  );
}

// Songliste für den Admin: alle noch kommenden Songs dieses Spiels, einzeln austauschbar.
// Standardmäßig zugeklappt, damit auf einem Fernseher nichts verraten wird.
function SongPlan({ session, room, hidden, onChange }) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(null); // Index im Deck, der ersetzt werden soll
  const [q, setQ] = useState('');
  const deck = session.deck || [];
  const pos = session.pos ?? 0;
  const remaining = Math.max(0, room.total_rounds - room.round);
  const end = Math.min(deck.length, pos + remaining);
  const played = new Set(session.played || []);

  function swap(i, j) {
    if (i === j || j < 0) return;
    const d = [...deck];
    [d[i], d[j]] = [d[j], d[i]];
    onChange({ deck: d });
  }

  // zufällig gegen einen Song tauschen, der in diesem Spiel nicht mehr dran wäre –
  // aus dem vorderen Teil der Reserve, dort liegen die am längsten nicht gespielten
  function swapRandom(i) {
    if (end >= deck.length) return;
    const span = Math.min(deck.length - end, 25);
    swap(i, end + Math.floor(Math.random() * span));
  }

  function pick(songId) {
    swap(picking, deck.indexOf(songId));
    setPicking(null);
    setQ('');
  }

  const query = norm(q);
  const candidates =
    picking === null
      ? []
      : songs
          .filter((s) => !played.has(s.id) && !hidden.has(s.id) && s.id !== deck[picking])
          .filter((s) => !query || norm(`${s.title} ${s.artist} ${s.year}`).includes(query))
          .slice(0, 8);

  if (!remaining) return null;
  return (
    <div className="songplan">
      <button className="linkbtn" onClick={() => setOpen((o) => !o)}>
        {open ? 'Songliste ausblenden ▴' : `Songliste anzeigen (${end - pos}) ▾`}
      </button>
      {open && (
        <ol className="plan">
          {deck.slice(pos, end).map((id, k) => {
            const i = pos + k;
            const s = songById.get(id);
            if (!s) return null;
            return (
              <li key={`${i}-${id}`} className={picking === i ? 'picking' : ''}>
                <div className="plan-row">
                  <span className="rn">{room.round + k + 1}</span>
                  <div className="plan-text">
                    <strong>{s.title}</strong>
                    <span>
                      {s.artist} · {s.year}
                    </span>
                  </div>
                  <button className="iconbtn" title="Zufällig austauschen" onClick={() => swapRandom(i)}>
                    ⇄
                  </button>
                  <button
                    className="iconbtn"
                    title="Song auswählen"
                    onClick={() => {
                      setPicking(picking === i ? null : i);
                      setQ('');
                    }}
                  >
                    ✎
                  </button>
                </div>
                {picking === i && (
                  <div className="plan-pick">
                    <input
                      className="input small"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Titel, Interpret oder Jahr …"
                      autoFocus
                    />
                    <ul>
                      {candidates.map((c) => (
                        <li key={c.id}>
                          <button className="result" onClick={() => pick(c.id)}>
                            <strong>{c.title}</strong>
                            <span>
                              {c.artist} · {c.year}
                            </span>
                          </button>
                        </li>
                      ))}
                      {!candidates.length && <li className="muted small">Nichts gefunden</li>}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
