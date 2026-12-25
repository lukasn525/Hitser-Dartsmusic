import { useEffect, useState } from 'react';
import Host from './Host.jsx';
import Player from './Player.jsx';
import Library from './Library.jsx';
import { LogoMark, Rules, Sheet, YearFan } from './components.jsx';

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key)) || null;
  } catch {
    return null;
  }
};

const currentPath = () => window.location.pathname.replace(/\/+$/, '');
const isHostPath = () => currentPath() === '/host';
const isSongsPath = () => currentPath() === '/songs';

// Rahmen der App: Startmenü, Mitspielen, Admin. Ein laufendes Spiel wird beim Neuladen direkt fortgesetzt.
export default function App() {
  const urlCode = new URLSearchParams(window.location.search).get('code') || '';
  const [view, setView] = useState(() => {
    if (isHostPath()) return 'host';
    if (isSongsPath()) return 'songs';
    if (urlCode) return 'player';
    if (read('wq-player')) return 'player';
    return 'menu';
  });

  // Browser-Zurück: Pfad bestimmt Admin oder Startmenü
  useEffect(() => {
    const onPop = () => setView(isHostPath() ? 'host' : isSongsPath() ? 'songs' : 'menu');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const [fresh, setFresh] = useState(false);

  function go(next, opts = {}) {
    setFresh(!!opts.fresh);
    const path = next === 'host' ? '/host' : next === 'songs' ? '/songs' : '/';
    if (window.location.pathname !== path || window.location.search) window.history.pushState(null, '', path);
    setView(next);
    window.scrollTo(0, 0);
  }

  if (view === 'host') return <Host onMenu={() => go('menu')} />;
  if (view === 'songs') return <Library onBack={() => go('menu')} />;
  if (view === 'player') return <Player initialCode={urlCode} fresh={fresh} onMenu={() => go('menu')} />;
  return (
    <Home
      onResume={() => go('player')}
      onJoin={() => go('player', { fresh: true })}
      onCreate={() => go('host')}
      onSongs={() => go('songs')}
    />
  );
}

function Home({ onResume, onJoin, onCreate, onSongs }) {
  const [rules, setRules] = useState(false);
  const player = read('wq-player');
  const host = read('wq-host');

  return (
    <main className="home">
      <div className="home-hero">
        <div className="home-mark">
          <LogoMark />
        </div>
        <h1>Kappl Hitster</h1>
        <p className="home-sub">Après-Ski Edition</p>
      </div>

      <YearFan />

      <p className="home-claim">Song erkennen, Jahr raten – von Hütte bis Charts.</p>

      <div className="home-actions">
        {host && (
          <button className="btn primary big" onClick={onCreate}>
            Als Admin weiterspielen · {host.code}
          </button>
        )}
        {player && (
          <button className={`btn big ${host ? '' : 'primary'}`} onClick={onResume}>
            Weiterspielen · {player.code}
          </button>
        )}
        <button className={`btn big ${player || host ? '' : 'primary'}`} onClick={onJoin}>
          Mitspielen
        </button>
        {!host && (
          <button className="btn big" onClick={onCreate}>
            Spiel erstellen
          </button>
        )}
        <div className="home-links">
          <button className="btn ghost" onClick={() => setRules(true)}>
            Spielregeln
          </button>
          <button className="btn ghost" onClick={onSongs}>
            Songliste
          </button>
        </div>
      </div>

      <Sheet open={rules} onClose={() => setRules(false)} title="So geht's">
        <Rules />
      </Sheet>
    </main>
  );
}
