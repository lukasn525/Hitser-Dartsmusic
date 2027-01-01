import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import songs from './titel.js';
import { norm } from './norm.js';
import './styles.css';

// Öffentliche (publishable) Werte – dürfen im Frontend stehen. Alle Datenbank-Objekte beginnen mit ft2_.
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
const FIGUREN = { '🍿': 'Popcorn', '🎬': 'Filmklappe', '👽': 'Alien', '🦖': 'Dino', '🧙': 'Zauberer', '🕵️': 'Detektiv', '🦸': 'Superheld', '🧛': 'Vampir', '🤖': 'Roboter', '🦈': 'Hai', '🚀': 'Rakete', '👑': 'Krone' };
const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);

// Prüft, ob ein Clip noch abspielbar ist, und lädt ihn dabei schon vor
const loads = (url) => new Promise((done) => {
  const a = new Audio();
  const end = (ok) => { clearTimeout(t); done(ok); };
  const t = setTimeout(() => end(false), 6000);
  a.onloadedmetadata = () => end(true);
  a.onerror = () => end(false);
  a.preload = 'auto';
  a.src = url;
});

// Fragt den Raum jede Sekunde ab; die Restzeit läuft dazwischen lokal weiter.
function useRoom(code, player) {
  const [room, setRoom] = useState(undefined);
  const [, tick] = useState(0);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    if (!code) return;
    const n = ++seq.current;
    try {
      const r = await rpc('ft2_state', { p_code: code, p_player: player || null });
      if (n === seq.current) setRoom(r && { ...r, startsAt: Date.now() + (r.start ?? 0) * 1000, endsAt: Date.now() + ((r.start ?? 0) + (r.left ?? 0)) * 1000 });
    } catch { /* nächster Versuch */ }
  }, [code, player]);
  useEffect(() => {
    refresh();
    const a = setInterval(refresh, 1000);
    const b = setInterval(() => tick((x) => x + 1), 250);
    return () => { seq.current++; clearInterval(a); clearInterval(b); };
  }, [refresh]);
  const left = ['playing', 'jahr'].includes(room?.status) ? Math.max(0, Math.ceil((room.endsAt - Date.now()) / 1000)) : 0;
  // 3, 2, 1 vor jedem Titel, danach 0
  const count = room?.status === 'playing' ? Math.min(3, Math.max(0, Math.ceil((room.startsAt - Date.now()) / 1000))) : 0;
  return { room, left, count, refresh };
}

function App() {
  const code = (new URLSearchParams(location.search).get('code') || '').toUpperCase();
  const [view, setView] = useState(code ? 'player' : 'home');
  const home = () => { history.replaceState(null, '', '/'); setView('home'); };
  if (view === 'host') return <Host onHome={home} />;
  if (view === 'halle') return <Halle onHome={home} />;
  if (view === 'player') return <Player urlCode={code} onHome={home} />;
  const h = load('ft-host'), p = load('ft-player');
  return (
    <main className="home">
      <Sign on><span>Film</span><span>Musik</span><span>Quiz</span></Sign>
      <p>Die Musik läuft, du hast vier Karten: Aus welchem Film oder welcher Serie stammt sie?</p>
      <div className="actions">
        <button className="btn main" onClick={() => setView('player')}>{p ? `Weiterspielen in Raum ${p.code}` : 'Mitspielen'}</button>
        <button className="btn" onClick={() => setView('host')}>{h ? `Raum ${h.code} weiter leiten` : 'Spiel erstellen'}</button>
        <button className="link" onClick={() => setView('halle')}>Ewige Bestenliste</button>
      </div>
    </main>
  );
}

// Kinotafel. Die Glühbirnen zeigen die Restzeit: pro Sekunde geht eine aus.
function Sign({ children, text, as: Tag = 'h1', left, total, on }) {
  const n = total || 20;
  const lit = left ?? n;
  const top = Math.ceil(n / 2);
  const bulb = (i) => <i key={i} className={i < lit ? 'an' : ''} />;
  const longest = text ? Math.max(...text.split(/\s+/).map((w) => w.length), text.length / 3) : 0;
  const size = text ? `${Math.min(15, 150 / longest)}vw` : '24vw';
  return (
    <div className={`sign ${on ? 'an' : ''} ${left > 0 && left <= 5 ? 'endspurt' : ''}`}>
      <div className="bulbs top" aria-hidden="true">{Array.from({ length: top }, (_, i) => bulb(i))}</div>
      <div className="panel" style={{ '--gross': size }}><Tag>{text || children}</Tag></div>
      <div className="bulbs bottom" aria-hidden="true">{Array.from({ length: n - top }, (_, i) => bulb(top + i))}</div>
    </div>
  );
}

// Alle Regeln sind beim Erstellen einzeln wählbar
const REGELN = [
  ['Bonuspunkte', [
    ['finale', 'Finalrunde', 'Die letzte Runde zählt doppelt.'],
    ['serie', 'Serienbonus', 'Ab 3 richtigen in Folge +3, ab 5 gibt es +5.'],
    ['buzzer', 'Schnellster', 'Wer zuerst richtig tippt, bekommt +5.'],
    ['allein', 'Alleinwisser', 'Liegt nur einer richtig, bekommt er +10.'],
  ]],
  ['Joker, je einmal pro Spiel', [
    ['halb', '50/50', 'Zwei falsche Karten verschwinden.'],
    ['doppelt', 'Doppelt oder nichts', 'Vor der Runde setzen: richtig zählt doppelt, falsch kostet 10.'],
    ['popcorn', 'Popcorn werfen', 'Nimmt jemandem 3 Sekunden lang die Sicht.'],
    ['trinken', 'Prost', 'Nach einer Auflösung muss jemand einen Schluck nehmen, egal wovon.'],
  ]],
  ['Besondere Runden', [
    ['blitz', 'Blitzrunde', 'Jede 4. Runde dauert nur 5 Sekunden.'],
    ['jahr', 'Jahresfrage', 'Nach jeder 3. Runde: Aus welchem Jahr? Richtig gibt +5.'],
    ['teams', 'Teams', 'Rot gegen Blau, es zählt der Schnitt pro Kopf.'],
  ]],
];
const TEAMS = { rot: 'Team Rot', blau: 'Team Blau' };

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Zählt von a nach b, sobald go wahr wird
function Count({ from, to, go }) {
  const [v, setV] = useState(go ? to : from);
  useEffect(() => {
    if (!go) return;
    if (calm() || from === to) { setV(to); return; }
    const t0 = performance.now();
    let f;
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 800));
      setV(Math.round(from + (to - from) * k));
      if (k < 1) f = requestAnimationFrame(step);
    };
    f = requestAnimationFrame(step);
    return () => cancelAnimationFrame(f);
  }, [go, from, to]);
  return v;
}

// Zeigt bei der Auflösung erst den alten Stand, dann zählen die Punkte hoch und die Plätze tauschen
function Table({ room }) {
  const reveal = room.status === 'reveal';
  const [go, setGo] = useState(!reveal || calm());
  useEffect(() => {
    if (go) return;
    const t = setTimeout(() => setGo(true), 1100);
    return () => clearTimeout(t);
  }, []);
  const before = (p) => p.score - (reveal ? p.points || 0 : 0);
  const old = [...room.players].sort((x, y) => before(y) - before(x));
  return (
    <ol className="table">
      {room.players.map((p, i) => {
        const was = old.indexOf(p);
        return (
          <li key={p.name} className={`${p.me ? 'me' : ''} ${go && was > i ? 'hoch' : ''}`} style={{ transform: go ? 'none' : `translateY(${(was - i) * 100}%)` }}>
            <span className="platz">{(go ? i : was) + 1}.</span>
            <span className="figur" aria-hidden="true">{p.avatar}</span>
            <span className={`name ${p.team || ''}`}>{p.name}{reveal && p.bonus?.length > 0 && <small>{p.bonus.join(', ')}</small>}</span>
            {reveal && go && p.streak >= 3 && <span className="flamme" title={`${p.streak} richtige in Folge`}>🔥 {p.streak}</span>}
            {reveal && p.points !== 0 && <em className={p.points < 0 ? 'minus' : ''}>{p.points > 0 ? `+${p.points}` : `−${-p.points}`}</em>}
            <strong><Count from={before(p)} to={p.score} go={go} /></strong>
          </li>
        );
      })}
    </ol>
  );
}

const teamStand = (room) => Object.keys(TEAMS).map((t) => {
  const ps = room.players.filter((p) => p.team === t);
  return { t, name: TEAMS[t], schnitt: ps.length ? Math.round(ps.reduce((a, p) => a + p.score, 0) / ps.length) : 0, da: ps.length };
});
const sieger = (room) => {
  if (!room.players.length) return 'Abspann';
  const [a, b] = room.opts.teams ? teamStand(room).map((x) => [x.name, x.schnitt]).sort((x, y) => y[1] - x[1]) : room.players.map((p) => [p.name, p.score]);
  return b && a[1] === b[1] ? 'Gleichstand' : `${a[0]} gewinnt`;
};
function Teams({ room }) {
  if (!room.opts.teams) return null;
  const st = teamStand(room);
  return <div className="teams">{st.map((x) => <p key={x.t} className={x.t}><span>{x.name}</span><b>{x.schnitt}</b></p>)}</div>;
}

// Zeigt live, wer schon getippt hat
const Live = ({ room }) => (
  <ul className="live" aria-label={`${room.players.filter((p) => p.done).length} von ${room.players.length} haben getippt`}>
    {room.players.map((p) => <li key={p.name} className={p.done ? 'fertig' : ''}><span className="figur">{p.avatar}</span>{p.name}<i>{p.done ? 'hat getippt' : 'grübelt'}</i></li>)}
  </ul>
);

// Nach der Auflösung: wer auf welcher Karte lag
const Tipps = ({ room, kurz }) => (
  <div className="tickets tipps">
    {room.options.map((c) => {
      const wer = room.players.filter((p) => p.answer === c);
      if (kurz && !wer.length) return null;
      return <div key={c} className={`ticket ${c === room.solution ? '' : 'weg'}`}><span>{c}</span>{wer.length > 0 && <small>{wer.map((p) => `${p.avatar} ${p.name}`).join('  ')}</small>}</div>;
    })}
  </div>
);

const Countdown = ({ room, n }) => (
  <div className="countdown" role="timer"><Ansage room={room} /><Sign on text={String(n)} key={n} /><p>Ohren auf, gleich läuft die Musik</p></div>
);

const Ansage = ({ room }) => {
  const t = [room.finale && 'Finalrunde: Alle Punkte zählen doppelt', room.blitz && 'Blitzrunde: nur 5 Sekunden'].filter(Boolean).join('. ');
  return t ? <p className="ansage">{t}</p> : null;
};
const Vorschau = ({ room }) => {
  const t = room.round >= room.total ? '' : room.nextFinale ? 'Als Nächstes: Finale, zählt doppelt' : room.nextBlitz ? 'Als Nächstes: Blitzrunde' : '';
  return t ? <p className="vorschau">{t}</p> : null;
};

function Ergebnis({ room }) {
  const n = room.players.length, ok = room.players.filter((p) => p.right).length;
  if (n < 2 || (ok > 0 && ok < n)) return null;
  return <>{ok === n && <Konfetti />}<p className="ergebnis">{ok ? 'Alle richtig!' : 'Niemand! Das wusste keiner.'}</p></>;
}
function Konfetti() {
  const [teile] = useState(() => Array.from({ length: 60 }, (_, i) => ({ left: `${Math.random() * 100}%`, animationDelay: `${Math.random() * 0.8}s`, animationDuration: `${1.8 + Math.random() * 1.6}s`, background: `var(--k${i % 4})` })));
  return calm() ? null : <div className="konfetti" aria-hidden="true">{teile.map((t, i) => <i key={i} style={t} />)}</div>;
}
const Prost = ({ room }) => room.players.filter((p) => p.prost?.length).map((p) => (
  <p key={p.name} className="prost">🍻 {p.prost.join(' und ')} {p.prost.length > 1 ? 'prosten' : 'prostet'} {p.me ? 'dir' : p.name} zu: {p.prost.length > 1 ? `${p.prost.length} Schlucke` : 'ein Schluck'}!</p>
));

function Popcorn({ von }) {
  const [da, setDa] = useState(true);
  const [teile] = useState(() => Array.from({ length: 70 }, () => ({ left: `${Math.random() * 100 - 6}%`, top: `${Math.random() * 100 - 6}%`, rotate: `${Math.random() * 360}deg` })));
  useEffect(() => { const t = setTimeout(() => setDa(false), 3000); return () => clearTimeout(t); }, []);
  return da ? <div className="popcorn"><span aria-hidden="true">{teile.map((t, i) => <i key={i} style={t}>🍿</i>)}</span><p role="alert">{von} wirft Popcorn!</p></div> : null;
}

// Joker, die auf Mitspieler zielen, fragen erst nach dem Ziel
function Joker({ room, self, use }) {
  const [ziel, setZiel] = useState(null);
  const frei = (k) => room.opts[k] && !self.used.includes(k);
  const andere = room.players.filter((p) => !p.me && (ziel !== 'popcorn' || !p.done));
  const go = (k, name) => { setZiel(null); use(k, name); };
  const live = room.status === 'playing', pause = room.status === 'reveal' || room.status === 'lobby';
  const knoepfe = [
    live && frei('halb') && !self.answer && ['halb', '50/50', () => go('halb')],
    live && frei('popcorn') && !room.blitz && room.players.length > 1 && ['popcorn', '🍿 Popcorn werfen', () => setZiel('popcorn')],
    pause && frei('doppelt') && room.round < room.total && ['doppelt', 'Nächste Runde: doppelt oder nichts', () => go('doppelt')],
    room.status === 'reveal' && frei('trinken') && room.players.length > 1 && ['trinken', '🍻 Jemanden trinken lassen', () => setZiel('trinken')],
  ].filter(Boolean);
  if (ziel && (ziel === 'popcorn' ? live : room.status === 'reveal')) return (
    <div className="box">
      <p><b>{ziel === 'popcorn' ? 'Wen soll das Popcorn treffen?' : 'Wer soll trinken?'}</b></p>
      {!andere.length && <p className="dim">Alle haben schon getippt.</p>}
      <div className="jokerleiste">{andere.map((p) => <button key={p.name} onClick={() => go(ziel, p.name)}>{p.avatar} {p.name}</button>)}<button onClick={() => setZiel(null)}>Abbrechen</button></div>
    </div>
  );
  return knoepfe.length ? <div className="jokerleiste">{knoepfe.map(([k, l, f]) => <button key={k} onClick={f}>{l}</button>)}</div> : null;
}

function Halle({ onHome }) {
  const [liste, setListe] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { rpc('ft2_halle', {}).then(setListe).catch((e) => setError(e.message)); }, []);
  return (
    <main>
      <button className="link back" onClick={onHome}>‹ Zurück</button>
      <Sign on text="Ewige Bestenliste" />
      <div className="box">
        {error ? <p className="error">{error}</p> : !liste ? <p>Lade …</p> : !liste.length ? <p>Noch leer. Hier landet jedes Spiel ab zwei Spielern, das ihr zu Ende spielt.</p> : (
          <ol className="table">{liste.map((p, i) => (
            <li key={p.name}><span className="platz">{i + 1}.</span><span className="figur">{p.avatar}</span>
              <span className="name">{p.name}<small>{p.games} {p.games === 1 ? 'Spiel' : 'Spiele'}, Rekord {p.best}</small></span>
              <strong>{p.wins} {p.wins === 1 ? 'Sieg' : 'Siege'}</strong></li>
          ))}</ol>
        )}
      </div>
    </main>
  );
}

// Abspann: Auszeichnungen rollen einmal durch und bleiben danach stehen
function Credits({ room }) {
  const [still, setStill] = useState(calm);
  const ps = room.players;
  const top = (val, pick, text) => {
    const list = ps.filter((p) => val(p) != null);
    if (!list.length) return null;
    const best = pick(...list.map(val));
    return { who: list.filter((p) => val(p) === best), text: text(best) };
  };
  const num = (n) => String(n).replace('.', ',');
  const rows = [
    ['Siegerteam', room.opts.teams && sieger(room) !== 'Gleichstand' ? { who: room.players.filter((p) => TEAMS[p.team] === sieger(room).replace(' gewinnt', '')), text: sieger(room) } : null],
    ['Hauptrolle', top((p) => p.score || null, Math.max, (n) => `${n} Punkte`)],
    ['Schnellster Finger', top((p) => p.fastest, Math.min, (n) => `richtig nach ${num(n)} Sekunden`)],
    ['Absolutes Gehör', top((p) => p.hits || null, Math.max, (n) => `${n} von ${room.round} erkannt`)],
    ['Serienheld', top((p) => (p.best >= 2 ? p.best : null), Math.max, (n) => `${n} richtige in Folge`)],
    ['Statistenrolle', ps.length > 2 && ps.at(-1).score < ps.at(-2).score ? { who: [ps.at(-1)], text: 'Ohne dich wäre die Bühne leer' } : null],
  ].filter(([, a]) => a);
  return (
    <section className={`credits ${still ? 'steht' : ''}`} aria-label="Abspann" tabIndex={still ? 0 : -1}>
      <div className="rolle" onAnimationEnd={() => setStill(true)}>
        {rows.map(([role, a]) => (
          <div key={role}>
            <p>{role}</p>
            {a.who.map((p) => <h3 key={p.name}>{p.avatar} {p.name}</h3>)}
            <p className="dim">{a.text}</p>
          </div>
        ))}
        <div><p>Außerdem dabei</p>{ps.map((p) => <h3 key={p.name}>{p.avatar} {p.name}</h3>)}</div>
        <h3 className="ende">Ende</h3>
      </div>
    </section>
  );
}

const Song = ({ room, cover }) => (
  <div className="song">
    {cover && <img src={cover} alt="" />}
    <p><b>{room.song.title}</b>{room.song.artist}{room.year && <><br />{room.kind === 'serie' ? 'Serienstart' : 'Film von'} {room.year}</>}</p>
  </div>
);

function Player({ urlCode, onHome }) {
  const [me, setMe] = useState(() => { const s = load('ft-player'); return s && (!urlCode || s.code === urlCode) ? s : null; });
  const [code, setCode] = useState(urlCode);
  const [name, setName] = useState(load('ft-name') || '');
  const [figur, setFigur] = useState(() => load('ft-figur') || shuffle(Object.keys(FIGUREN))[0]);
  const [picked, setPicked] = useState(null);
  const [error, setError] = useState('');
  const { room, left, count, refresh } = useRoom(me?.code, me?.player);
  const leave = () => { save('ft-player', null); setMe(null); onHome(); };
  useEffect(() => { setPicked(null); setError(''); }, [room?.round, room?.status]);

  async function join(e) {
    e.preventDefault();
    try {
      const m = await rpc('ft2_join', { p_code: code, p_name: name, p_avatar: figur });
      save('ft-player', m); save('ft-name', m.name); save('ft-figur', figur); setError(''); setMe(m);
    } catch (x) { setError(x.message); }
  }
  async function send(fn, args) {
    try { await rpc(fn, { p_player: me.player, ...args }); setError(''); }
    catch (x) { setError(x.message); setPicked(null); }
    refresh();
  }
  const answer = (title) => { setPicked(title); send('ft2_answer', { p_title: title }); };
  const jahr = (y) => { setPicked(y); send('ft2_year', { p_year: y }); };
  const joker = (art, ziel) => send('ft2_joker', { p_art: art, p_ziel: ziel || null });

  if (!me) return (
    <main>
      <button className="link back" onClick={onHome}>‹ Zurück</button>
      <form className="box" onSubmit={join}>
        <h2>Mitspielen</h2>
        <label>Raum-Code<input className="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))} autoCapitalize="characters" autoComplete="off" placeholder="ABCD" /></label>
        <label>Dein Name<input value={name} onChange={(e) => setName(e.target.value.slice(0, 20))} autoComplete="nickname" /></label>
        <fieldset><legend>Deine Figur</legend><div className="figuren">{Object.entries(FIGUREN).map(([f, l]) => <button key={f} type="button" aria-label={l} aria-pressed={f === figur} className={f === figur ? 'on' : ''} onClick={() => setFigur(f)}>{f}</button>)}</div></fieldset>
        <button className="btn main" disabled={code.length !== 4 || !name.trim()}>Beitreten</button>
        {error && <p className="error">{error}</p>}
      </form>
    </main>
  );
  if (room === undefined) return <main><p>Verbinde …</p></main>;
  const self = room?.players.find((p) => p.me);
  if (!room || !self) return <main><div className="box"><p>Diesen Raum gibt es nicht mehr.</p><button className="btn main" onClick={leave}>Zum Start</button></div></main>;
  const mine = (room.status === 'jahr' ? self.yearAnswer : self.answer) || picked;
  const zu = (c) => self.hidden?.includes(c);
  return (
    <main>
      <header><span>{self.avatar} {self.name}</span><span>{room.round > 0 && `Runde ${room.round} von ${room.total}`}</span><b>{self.score} Punkte</b></header>
      {room.status === 'lobby' && (
        <>
          <Sign on text="Gleich geht’s los" />
          {room.opts.teams && <div className="teamwahl">{Object.entries(TEAMS).map(([t, l]) => <button key={t} className={`${t} ${self.team === t ? 'on' : ''}`} aria-pressed={self.team === t} onClick={() => send('ft2_team', { p_team: t })}>{l}</button>)}</div>}
          <Joker room={room} self={self} use={joker} />
          {self.bet === room.round + 1 && <p className="ansage">Gesetzt: Die nächste Runde zählt für dich doppelt oder nichts.</p>}
          <div className="box"><Table room={room} /></div>
        </>
      )}
      {room.status === 'playing' && count > 0 && <Countdown room={room} n={count} />}
      {room.status === 'playing' && count === 0 && (
        <>
          <Ansage room={room} />
          <Sign text="Woher ist die Musik?" left={left} total={room.duration} />
          <div className="feld">
            <div className="tickets">
              {room.options.map((c) => <button key={c} className={`ticket ${mine === c ? 'on' : mine || left === 0 || zu(c) ? 'weg' : ''} ${zu(c) ? 'zu' : ''}`} disabled={!!mine || left === 0 || zu(c)} onClick={() => answer(c)}>{c}</button>)}
            </div>
            {self.popcorn && !mine && <Popcorn key={room.round} von={self.popcorn} />}
          </div>
          {self.bet === room.round && <p className="ansage">Du hast gesetzt: doppelt oder nichts.</p>}
          <p role="status">{mine ? 'Getippt. Die anderen überlegen noch.' : left === 0 ? 'Die Zeit ist um.' : `Noch ${left} Sekunden`}</p>
          <Joker room={room} self={self} use={joker} />
          <Live room={room} />
        </>
      )}
      {room.status === 'jahr' && (
        <>
          <Sign text={room.solution} left={left} total={room.duration} />
          <h2>{room.kind === 'serie' ? 'Wann lief die Serie an?' : 'Wann kam der Film heraus?'}</h2>
          <div className="tickets jahre">{room.years.map((y) => <button key={y} className={`ticket ${mine === y ? 'on' : mine || left === 0 ? 'weg' : ''}`} disabled={!!mine || left === 0} onClick={() => jahr(y)}>{y}</button>)}</div>
          <Live room={room} />
        </>
      )}
      {room.status === 'reveal' && (
        <>
          <p className={`verdict ${self.right ? 'ok' : 'no'}`}>{self.right ? `Richtig, ${self.points} Punkte` : self.answer ? `Daneben, du hattest ${self.answer}` : 'Du hast nicht getippt'}{!self.right && self.points !== 0 && ` (${self.points > 0 ? '+' : '−'}${Math.abs(self.points)})`}</p>
          {self.bonus?.length > 0 && <p className="meinbonus">{self.bonus.join(', ')}</p>}
          <Prost room={room} />
          <Ergebnis key={room.round} room={room} />
          <Sign on text={room.solution} />
          <Tipps room={room} kurz />
          <Vorschau room={room} />
          <Joker room={room} self={self} use={joker} />
          {self.bet === room.round + 1 && <p className="ansage">Gesetzt: Die nächste Runde zählt für dich doppelt oder nichts.</p>}
          <Teams room={room} />
          <div className="box"><Table key={room.round} room={room} /><Song room={room} /></div>
        </>
      )}
      {room.status === 'finished' && <><Sign on text={room.opts.teams ? sieger(room) : `Platz ${room.players.indexOf(self) + 1}`} />{room.round > 0 && <Credits room={room} />}<Teams room={room} /><div className="box"><Table room={room} /></div><button className="btn main" onClick={leave}>Zum Start</button></>}
      {error && <p className="error">{error}</p>}
      {room.status !== 'finished' && <button className="link" onClick={leave}>Spiel verlassen</button>}
    </main>
  );
}

function Host({ onHome }) {
  const [game, setGame] = useState(() => load('ft-host'));
  const [rounds, setRounds] = useState(10);
  const [duration, setDuration] = useState(20);
  const [kind, setKind] = useState('alle');
  const [opts, setOpts] = useState(() => load('ft-opts') || {});
  const [cover, setCover] = useState(null);
  const [files, setFiles] = useState({});
  const [next, setNext] = useState(null); // { id, url, cover }
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const audio = useRef(null);
  const startTimer = useRef(0);
  const { room, left, count, refresh } = useRoom(game?.code);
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
        const song = songs.find((x) => x.id === id);
        let hit = files[id] ? { url: files[id] } : song.url && (await loads(song.url)) ? song : null;
        for (let t = 0; !hit && t < 2 && !off; t++) {
          const r = await fetch(`/api/preview?id=${id}`).then((x) => x.json()).catch(() => ({ retry: true }));
          if (r.url) hit = r;
          if (hit || !r.retry) break;
          await new Promise((x) => setTimeout(x, 1500));
        }
        if (hit) { if (!off) setNext({ id, url: hit.url, cover: hit.cover }); return; }
      }
      if (!off) setError('Kein weiterer Titel mit Ton gefunden.');
    })();
    return () => { off = true; };
  }, [game?.code, deckKey, files]);

  async function create() {
    setBusy(true); setError('');
    save('ft-opts', opts);
    try {
      const r = await rpc('ft2_create', { p_rounds: rounds, p_duration: duration, p_opts: opts });
      // zuletzt gespielte Titel nach hinten
      const old = load('ft-played') || [];
      const ids = songs.filter((s) => kind === 'alle' || s.kind === kind).map((s) => s.id);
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
    a.muted = true; // läuft während des Countdowns stumm mit und springt dann auf Anfang
    clearTimeout(startTimer.current);
    setCover(null); // erst nach dem Start setzen, sonst verrät das Cover den Titel
    play(); // direkt im Klick, sonst blockiert der Browser den Ton
    try {
      await rpc('ft2_start', { p_code: game.code, p_secret: game.secret, p_song: next.id });
      startTimer.current = setTimeout(() => { a.currentTime = 0; a.muted = false; if (a.paused) play(); }, 3400);
      save('ft-played', [...(load('ft-played') || []).filter((i) => i !== next.id), next.id]);
      await refresh();
      setCover(next.cover);
      store({ ...game, deck: [...game.deck.filter((i) => i !== next.id), next.id] });
    } catch (e) { a.pause(); setError(e.message); }
    setBusy(false);
  }
  const act = useCallback(async (fn, extra) => {
    try { await rpc(fn, { p_code: game.code, p_secret: game.secret, ...extra }); await refresh(); } catch (e) { setError(e.message); }
  }, [game, refresh]);

  // Auflösen, sobald alle getippt haben oder die Zeit um ist
  const done = room?.players.filter((p) => p.done).length ?? 0;
  const laeuft = room?.status === 'playing' || room?.status === 'jahr';
  const over = laeuft && (left === 0 || (done > 0 && done === room.players.length));
  useEffect(() => {
    if (!over) return;
    const t = setTimeout(() => act('ft2_reveal', { p_from: room.status }), left === 0 ? 1500 : 300);
    return () => clearTimeout(t);
  }, [over, room?.round, room?.status]);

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
  const quit = () => { clearTimeout(startTimer.current); audio.current?.pause(); store(null); onHome(); };
  const player = <audio ref={audio} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />;

  const Chips = ({ title, value, set, items }) => (
    <fieldset><legend>{title}</legend><div className="chips">{items.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} className={v === value ? 'on' : ''} onClick={() => set(v)}>{l}</button>)}</div></fieldset>
  );

  if (!game) return (
    <main>{player}
      <button className="link back" onClick={onHome}>‹ Zurück</button>
      <div className="box">
        <h2>Neues Spiel</h2>
        {Chips({ title: 'Was wird gespielt?', value: kind, set: setKind, items: [['alle', 'Beides'], ['serie', 'Serien'], ['film', 'Filme']] })}
        {Chips({ title: 'Runden', value: rounds, set: setRounds, items: [5, 10, 15, 20, 30].map((n) => [n, n]) })}
        {Chips({ title: 'Zeit pro Titel', value: duration, set: setDuration, items: [10, 20, 30].map((n) => [n, `${n} s`]) })}
        <button type="button" className="link back" onClick={() => setOpts(Object.values(opts).some(Boolean) ? {} : Object.fromEntries(REGELN.flatMap(([, l]) => l.map(([k]) => [k, true]))))}>{Object.values(opts).some(Boolean) ? 'Alle Extras ausschalten' : 'Alle Extras einschalten'}</button>
        {REGELN.map(([titel, liste]) => (
          <fieldset key={titel}><legend>{titel}</legend>
            {liste.map(([k, name, text]) => (
              <label key={k} className="schalter"><input type="checkbox" checked={!!opts[k]} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} /><span><b>{name}</b>{text}</span></label>
            ))}
          </fieldset>
        ))}
        <p className="dim">Die Musik kommt aus diesem Gerät. Verbinde es am besten mit einer Box.</p>
        <button className="btn main" disabled={busy} onClick={create}>Raum erstellen</button>
        {error && <p className="error">{error}</p>}
      </div>
    </main>
  );
  if (!room) return <main>{player}<div className="box"><p>{room === null ? 'Diesen Raum gibt es nicht mehr.' : 'Lade Raum …'}</p><button className="btn" onClick={quit}>Zum Start</button></div></main>;
  const last = room.round >= room.total;
  return (
    <main className="wide">{player}
      <header><span>Raum <b>{room.code}</b></span><span>{room.round > 0 && `Runde ${room.round} von ${room.total}`}</span></header>
      {room.status === 'lobby' && (
        <>
          <div className="lobby">
            {qr && <img className="qr" src={qr} alt="QR-Code zum Beitreten" />}
            <div className="actions">
              <p>Scannen oder {location.host} öffnen und diesen Code eingeben:</p>
              <p className="raum">{room.code}</p>
              {room.players.length ? <ul className="names">{room.players.map((p) => <li key={p.name} className={p.team || ''}>{p.avatar} {p.name}</li>)}</ul> : <p className="dim">Noch ist niemand da.</p>}
            </div>
          </div>
          <details className="box">
            <summary>Eigene MP3s verwenden</summary>
            <label>Der Name des Films oder der Serie muss im Dateinamen stehen.<input type="file" accept="audio/*" multiple onChange={addFiles} /></label>
            {Object.keys(files).length > 0 && <p className="dim">{Object.keys(files).length} eigene Titel geladen</p>}
          </details>
        </>
      )}
      {room.status === 'playing' && count > 0 && <Countdown room={room} n={count} />}
      {room.status === 'playing' && count === 0 && (
        <>
          <Ansage room={room} />
          <Sign text="Woher ist die Musik?" left={left} total={room.duration} />
          <div className="tickets">{room.options.map((c) => <div key={c} className="ticket">{c}</div>)}</div>
          <Live room={room} />
        </>
      )}
      {room.status === 'jahr' && (
        <>
          <Sign text={room.solution} left={left} total={room.duration} />
          <h2>{room.kind === 'serie' ? 'Wann lief die Serie an?' : 'Wann kam der Film heraus?'}</h2>
          <div className="tickets jahre">{room.years.map((y) => <div key={y} className="ticket">{y}</div>)}</div>
          <Live room={room} />
        </>
      )}
      {room.status === 'reveal' && (
        <>
          <Prost room={room} />
          <Ergebnis key={room.round} room={room} />
          <Sign on text={room.solution} />
          <Tipps room={room} />
          <Teams room={room} />
          <div className="box"><Song room={room} cover={cover} /><Table key={room.round} room={room} /></div>
          <Vorschau room={room} />
        </>
      )}
      {room.status === 'finished' && <><Sign on text={sieger(room)} />{room.round > 0 && room.players.length > 0 && <Credits room={room} />}<Teams room={room} /><div className="box"><Table room={room} /></div></>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {(room.status === 'lobby' || (room.status === 'reveal' && !last)) && <button className="btn main" disabled={busy || !next || !room.players.length} onClick={start}>{!room.players.length ? 'Warte auf Mitspieler …' : !next ? 'Lade Musik …' : room.round ? 'Nächster Titel' : 'Film ab'}</button>}
        {laeuft && count === 0 && <button className="btn main" onClick={() => act('ft2_reveal', { p_from: room.status })}>Jetzt auflösen</button>}
        {room.status === 'reveal' && last && <button className="btn main" onClick={() => { audio.current.pause(); act('ft2_finish'); }}>Endstand zeigen</button>}
        {((laeuft && count === 0) || room.status === 'reveal') && <button className="btn" onClick={() => (playing ? audio.current.pause() : play())}>{playing ? 'Ton anhalten' : 'Ton abspielen'}</button>}
        {room.status === 'finished' && <button className="btn main" onClick={quit}>Zum Start</button>}
      </div>
      {room.status !== 'finished' && <button className="link" onClick={() => confirm('Spiel für alle beenden?') && (clearTimeout(startTimer.current), audio.current.pause(), act('ft2_finish'))}>Spiel beenden</button>}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
