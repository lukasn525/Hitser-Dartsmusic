import { createClient } from '@supabase/supabase-js';

// Öffentliche (publishable) Werte – dürfen im Frontend stehen.
const url = import.meta.env.VITE_SUPABASE_URL || 'https://tdbsxbdzebjkaynyfagp.supabase.co';
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_sKvIbfSqsvMQnGPDxngkSw_2BesKpAc';

export const supabase = createClient(url, key, {
  auth: { persistSession: false },
  realtime: { params: { eventsPerSecond: 10 } },
});

export async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchRoom(roomId) {
  const { data, error } = await supabase.from('rooms').select('*').eq('id', roomId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchPlayers(roomId) {
  const { data, error } = await supabase
    .from('players')
    .select('*')
    .eq('room_id', roomId)
    .is('left_at', null)
    .order('score', { ascending: false })
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

// In der Songliste ausgeblendete Songs (kommen in keinem Spiel dran)
export async function fetchHiddenSongIds() {
  const { data, error } = await supabase.from('songs').select('id').eq('hidden', true);
  if (error) throw new Error(error.message);
  return new Set((data || []).map((r) => r.id));
}

// Hält Raum + Spielerliste per Realtime (mit Polling als Absicherung) aktuell.
export function watchRoom(roomId, { onRoom, onPlayers }) {
  let alive = true;
  const refresh = async () => {
    try {
      const [room, players] = await Promise.all([fetchRoom(roomId), fetchPlayers(roomId)]);
      if (!alive) return;
      onRoom?.(room);
      onPlayers?.(players);
    } catch {
      /* nächster Versuch beim Poll */
    }
  };

  const channel = supabase
    .channel(`room-${roomId}-${Math.random().toString(36).slice(2, 8)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, (p) => {
      if (p.new && alive) onRoom?.(p.new);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${roomId}` }, async () => {
      try {
        const players = await fetchPlayers(roomId);
        if (alive) onPlayers?.(players);
      } catch {
        /* ignore */
      }
    })
    .subscribe();

  refresh();
  const poll = setInterval(refresh, 4000);
  const onVis = () => document.visibilityState === 'visible' && refresh();
  document.addEventListener('visibilitychange', onVis);

  return () => {
    alive = false;
    clearInterval(poll);
    document.removeEventListener('visibilitychange', onVis);
    supabase.removeChannel(channel);
  };
}
