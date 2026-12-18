import { useEffect, useRef, useState } from 'react';

// Erkennt, ob eine neue Version deployt wurde (anderes JS-Bundle in index.html).
// Ist es gerade "sicher" (keine laufende Runde), wird automatisch neu geladen,
// sonst erscheint ein Hinweis zum Antippen.
const currentBundle = () => {
  const s = [...document.querySelectorAll('script[src]')].find((el) => /\/assets\/index-.*\.js/.test(el.src));
  return s ? new URL(s.src).pathname : null;
};

export function useUpdateCheck(safeToReload) {
  const [outdated, setOutdated] = useState(false);
  const safeRef = useRef(safeToReload);
  safeRef.current = safeToReload;

  useEffect(() => {
    const mine = currentBundle();
    if (!mine) return; // Entwicklungsmodus
    let stopped = false;
    const check = async () => {
      try {
        const html = await (await fetch('/', { cache: 'no-store' })).text();
        const m = html.match(/\/assets\/index-[^"']+\.js/);
        if (!stopped && m && m[0] !== mine) setOutdated(true);
      } catch {
        /* offline – später nochmal */
      }
    };
    check();
    const t = setInterval(check, 60000);
    const onVis = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    if (outdated && safeToReload) window.location.reload();
  }, [outdated, safeToReload]);

  return outdated;
}

export function UpdateBanner({ show }) {
  if (!show) return null;
  return (
    <button className="update-banner" onClick={() => window.location.reload()}>
      Neue Version verfügbar – nach der Runde wird neu geladen (oder hier tippen)
    </button>
  );
}
