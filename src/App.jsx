import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import songs from './titel.json';
import { norm } from './norm.js';
import './styles.css';

// Öffentliche (publishable) Werte – dürfen im Frontend stehen. Alle Datenbank-Objekte beginnen mit ft_.
const URL_ = 'https://tdbsxbdzebjkaynyfagp.supabase.co/rest/v1/rpc/';
const KEY = 'sb_publishable_sKvIbfSqsvMQnGPDxngkSw_2BesKpAc';
async function rpc(name, args) {
  const res = await fetch(URL_ + name, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.message || 'Keine Verbindung');
  return data;
}

const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const save = (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch { /* privater Modus */ } };
const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);

// Fragt den Raum jede Sekunde ab; die Restzeit läuft dazwischen lokal weiter.
function useRoom(code, player) {
  const [room, setRoom] = useState(undefined);
  const [, tick] = useState(0);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    if (!code) return;
    const n = ++seq.current;
    try {
      const r = await rpc('ft_state', { p_code: code, p_player: player || null });
      if (n === seq.current) setRoom(r && { ...r, endsAt: Date.now() + (r.left ?? 0) * 1000 });
    } catch { /* nächster Versuch */ }
  }, [code, player]);
  useEffect(() => {
    refresh();
    const a = setInterval(refresh, 1000);
    const b = setInterval(() => tick((x) => x + 1), 250);
    return () => { seq.current++; clearInterval(a); clearInterval(b); };
  }, [refresh]);
  const left = room?.status === 'playing' ? Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000)) : 0;
  return { room, left, refresh };
}

function App() {
  const code = (new URLSearchParams(location.search).get('code') || '').toUpperCase();
  const [view, setView] = useState(code ? 'player' : 'home');
  const home = () => { history.replaceState(null, '', '/'); setView('home'); };
  if (view === 'host') return <Host onHome={home} />;
  if (view === 'player') return <Player urlCode={code} onHome={home} />;
  const h = load('ft-host'), p = load('ft-player');
  return (
    <main className="home">
      <div className="ball">🎬</div>
      <h1>Filmmusik-Quiz</h1>
      <p>Zu welchem Film oder welcher Serie gehört die Musik?</p>
      <button className="btn main" onClick={() => setView('player')}>{p ? `Weiterspielen · ${p.code}` : 'Mitspielen'}</button>
      <button className="btn" onClick={() => setView('host')}>{h ? `Als Admin weiter · ${h.code}` : 'Spiel erstellen'}</button>
    </main>
  );
}

function Table({ room }) {
  return (
    <ol className="table">
      {room.players.map((p) => (
        <li key={p.name} className={p.me ? 'me' : ''}>
          <span>{p.name}</span>
          {room.status === 'reveal' && <em className={p.points ? 'ok' : ''}>{p.points ? `+${p.points}` : '0'}</em>}
          <strong>{p.score}</strong>
        </li>
      ))}
    </ol>
  );
}

function Solution({ room }) {
  const others = room.song.titles.filter((c) => c !== room.solution);
  return (
    <div className="solution">
      <small>Das war die Musik aus</small>
      <h2>{room.solution}</h2>
      <p>„{room.song.title}“ · {room.song.artist}</p>
      {others.length > 0 && <p className="dim">Läuft auch bei: {others.join(', ')}</p>}
    </div>
  );
}

const Timer = ({ left, total }) => (
  <div className={`timer ${left <= 5 ? 'low' : ''}`}><b>{left}</b><i style={{ width: `${(left / total) * 100}%` }} /></div>
);

function Player({ urlCode, onHome }) {
  const [me, setMe] = useState(() => { const s = load('ft-player'); return s && (!urlCode || s.code === urlCode) ? s : null; });
  const [code, setCode] = useState(urlCode);
  const [name, setName] = useState(load('ft-name') || '');
  const [picked, setPicked] = useState(null);
  const [error, setError] = useState('');
  const { room, left, refresh } = useRoom(me?.code, me?.player);
  const leave = () => { save('ft-player', null); setMe(null); onHome(); };
  useEffect(() => { setPicked(null); setError(''); }, [room?.round]);

  async function join(e) {
    e.preventDefault();
    try {
      const m = await rpc('ft_join', { p_code: code, p_name: name });
      save('ft-player', m); save('ft-name', m.name); setError(''); setMe(m);
    } catch (x) { setError(x.message); }
  }
  async function answer(club) {
    setPicked(club);
    try { await rpc('ft_answer', { p_player: me.player, p_title: club }); setError(''); }
    catch (x) { setError(x.message); setPicked(null); }
    refresh();
  }

  if (!me) return (
    <main>
      <button className="link" onClick={onHome}>‹ Zurück</button>
      <form className="card" onSubmit={join}>
        <h2>Mitspielen</h2>
        <label>Raum-Code<input className="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))} autoCapitalize="characters" autoComplete="off" placeholder="ABCD" /></label>
        <label>Dein Name<input value={name} onChange={(e) => setName(e.target.value.slice(0, 20))} autoComplete="nickname" /></label>
        <button className="btn main" disabled={code.length !== 4 || !name.trim()}>Beitreten</button>
        {error && <p className="error">{error}</p>}
      </form>
    </main>
  );
  if (room === undefined) return <main><p className="card">Verbinde …</p></main>;
  const self = room?.players.find((p) => p.me);
  if (!room || !self) return <main><div className="card"><p>Diesen Raum gibt es nicht mehr.</p><button className="btn main" onClick={leave}>Zum Start</button></div></main>;
  const mine = self.answer || picked;
  return (
    <main>
      <header><span>Raum {room.code}</span><span>{room.round > 0 && `Runde ${room.round}/${room.total}`}</span><b>{self.score} P.</b></header>
      {room.status === 'lobby' && <div className="card"><h2>Du bist drin, {self.name}!</h2><p>Gleich geht es los.</p><Table room={room} /></div>}
      {room.status === 'playing' && (
        <div className="card">
          <Timer left={left} total={room.duration} />
          <h2>Woher kennst du die Musik?</h2>
          <div className="options">
            {room.options.map((c) => <button key={c} className={mine === c ? 'on' : ''} disabled={!!mine || left === 0} onClick={() => answer(c)}>{c}</button>)}
          </div>
          <p className="dim">{mine ? 'Getippt! Warte auf die anderen …' : left === 0 ? 'Zeit ist um' : 'Je schneller richtig, desto mehr Punkte'}</p>
        </div>
      )}
      {room.status === 'reveal' && <div className="card"><p className={`verdict ${self.points ? 'ok' : 'no'}`}>{self.points ? `Richtig! +${self.points}` : self.answer ? `Daneben: ${self.answer}` : 'Keine Antwort'}</p><Solution room={room} /><Table room={room} /></div>}
      {room.status === 'finished' && <div className="card"><h2>Abspann!</h2><p>Platz {room.players.indexOf(self) + 1} mit {self.score} Punkten</p><Table room={room} /><button className="btn main" onClick={leave}>Zum Start</button></div>}
      {error && <p className="error">{error}</p>}
      {room.status !== 'finished' && <button className="link" onClick={leave}>Spiel verlassen</button>}
    </main>
  );
}

function Host({ onHome }) {
  const [game, setGame] = useState(() => load('ft-host'));
  const [rounds, setRounds] = useState(10);
  const [duration, setDuration] = useState(20);
  const [files, setFiles] = useState({});
  const [next, setNext] = useState(null); // { id, url }
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const audio = useRef(null);
  const { room, left, refresh } = useRoom(game?.code);
  const store = (g) => { save('ft-host', g); setGame(g); };
  const link = game && `${location.origin}/?code=${game.code}`;
  useEffect(() => { if (link) QRCode.toDataURL(link, { width: 480, margin: 1 }).then(setQr); }, [link]);

  // Nächsten Titel mit Ton suchen; Titel ohne Ton werden übersprungen.
  const deckKey = game?.deck?.join();
  useEffect(() => {
    if (!game) return;
    let off = false;
    setNext(null);
    (async () => {
      for (let i = 0; i < game.deck.length && !off; i++) {
        const id = game.deck[i];
        let url = files[id];
        for (let t = 0; !url && t < 2; t++) {
          const r = await fetch(`/api/preview?id=${id}`).then((x) => x.json()).catch(() => ({ retry: true }));
          url = r.url;
          if (url || !r.retry) break;
          await new Promise((x) => setTimeout(x, 1500));
        }
        if (url) { if (!off) setNext({ id, url }); return; }
      }
      if (!off) setError('Kein weiterer Titel mit Ton gefunden.');
    })();
    return () => { off = true; };
  }, [game?.code, deckKey, files]);

  async function create() {
    setBusy(true); setError('');
    try {
      const r = await rpc('ft_create', { p_rounds: rounds, p_duration: duration });
      // zuletzt gespielte Titel nach hinten
      const old = load('ft-played') || [];
      const ids = songs.map((s) => s.id);
      store({ ...r, deck: [...shuffle(ids.filter((i) => !old.includes(i))), ...old.filter((i) => ids.includes(i))] });
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  const play = () => audio.current.play().catch(() => {});
  async function start() {
    if (!next) return;
    setBusy(true); setError('');
    const a = audio.current;
    a.src = next.url;
    play(); // direkt im Klick, sonst blockiert der Browser den Ton
    try {
      await rpc('ft_start', { p_code: game.code, p_secret: game.secret, p_song: next.id });
      save('ft-played', [...(load('ft-played') || []).filter((i) => i !== next.id), next.id]);
      await refresh();
      store({ ...game, deck: [...game.deck.filter((i) => i !== next.id), next.id] });
    } catch (e) { a.pause(); setError(e.message); }
    setBusy(false);
  }
  const act = useCallback(async (fn) => {
    try { await rpc(fn, { p_code: game.code, p_secret: game.secret }); await refresh(); } catch (e) { setError(e.message); }
  }, [game, refresh]);

  // Auflösen, sobald alle getippt haben oder die Zeit um ist
  const done = room?.players.filter((p) => p.done).length ?? 0;
  const over = room?.status === 'playing' && (left === 0 || (done > 0 && done === room.players.length));
  useEffect(() => {
    if (!over) return;
    const t = setTimeout(() => act('ft_reveal'), left === 0 ? 1500 : 300);
    return () => clearTimeout(t);
  }, [over, room?.round]);

  function addFiles(e) {
    const m = {};
    for (const f of e.target.files) {
      const n = norm(f.name);
      const s = songs.find((x) => n.includes(norm(x.name)));
      if (s) m[s.id] = URL.createObjectURL(f);
    }
    setError(Object.keys(m).length ? '' : 'Kein Film und keine Serie in den Dateinamen erkannt.');
    setFiles((o) => ({ ...o, ...m }));
  }
  const quit = () => { audio.current?.pause(); store(null); onHome(); };
  const player = <audio ref={audio} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />;

  if (!game) return (
    <main>{player}
      <button className="link" onClick={onHome}>‹ Zurück</button>
      <div className="card">
        <h2>Neues Spiel</h2>
        <p>Dieses Gerät spielt die Musik ab, am besten über eine Box.</p>
        <label>Runden</label><div className="chips">{[5, 10, 15, 20].map((n) => <button key={n} className={n === rounds ? 'on' : ''} onClick={() => setRounds(n)}>{n}</button>)}</div>
        <label>Zeit pro Titel</label><div className="chips">{[10, 20, 30].map((n) => <button key={n} className={n === duration ? 'on' : ''} onClick={() => setDuration(n)}>{n} s</button>)}</div>
        <button className="btn main" disabled={busy} onClick={create}>Raum erstellen</button>
        {error && <p className="error">{error}</p>}
      </div>
    </main>
  );
  if (!room) return <main>{player}<div className="card"><p>{room === null ? 'Diesen Raum gibt es nicht mehr.' : 'Lade Raum …'}</p><button className="btn" onClick={quit}>Zum Start</button></div></main>;
  const last = room.round >= room.total;
  return (
    <main className="wide">{player}
      <header><span>Raum <b>{room.code}</b></span><span>{room.round > 0 && `Runde ${room.round}/${room.total}`}</span></header>
      {room.status === 'lobby' && (
        <div className="card">
          <h2>Beitreten</h2>
          {qr && <img className="qr" src={qr} alt="QR-Code zum Beitreten" />}
          <p>{location.host} · Code <b>{room.code}</b></p>
          <p className="names">{room.players.length ? room.players.map((p) => p.name).join(' · ') : 'Noch niemand da …'}</p>
          <label className="file">Eigene MP3s laden (Film oder Serie im Dateinamen)<input type="file" accept="audio/*" multiple onChange={addFiles} /></label>
          {Object.keys(files).length > 0 && <p className="dim">{Object.keys(files).length} eigene Titel geladen</p>}
        </div>
      )}
      {room.status === 'playing' && (
        <div className="card">
          <Timer left={left} total={room.duration} />
          <h2>Welcher Film, welche Serie?</h2>
          <div className="options show">{room.options.map((c) => <div key={c}>{c}</div>)}</div>
          <p>{done} von {room.players.length} haben getippt</p>
        </div>
      )}
      {room.status === 'reveal' && <div className="card"><Solution room={room} /><Table room={room} /></div>}
      {room.status === 'finished' && <div className="card"><h2>Abspann!</h2><Table room={room} /></div>}
      {error && <p className="error">{error}</p>}
      {(room.status === 'playing' || room.status === 'reveal') && <button className="btn" onClick={() => (playing ? audio.current.pause() : play())}>{playing ? 'Ton anhalten' : 'Ton abspielen'}</button>}
      {room.status === 'playing' && <button className="btn main" onClick={() => act('ft_reveal')}>Jetzt auflösen</button>}
      {(room.status === 'lobby' || (room.status === 'reveal' && !last)) && <button className="btn main" disabled={busy || !next || !room.players.length} onClick={start}>{!room.players.length ? 'Warte auf Mitspieler …' : !next ? 'Lade Musik …' : room.round ? 'Nächster Titel' : 'Film ab!'}</button>}
      {room.status === 'reveal' && last && <button className="btn main" onClick={() => { audio.current.pause(); act('ft_finish'); }}>Endstand zeigen</button>}
      {room.status === 'finished' ? <button className="btn main" onClick={quit}>Zum Start</button>
        : <button className="link" onClick={() => confirm('Spiel für alle beenden?') && act('ft_finish')}>Spiel beenden</button>}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
