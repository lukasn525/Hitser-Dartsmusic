-- Entfernt alles vom Torhymnen-Quiz aus Supabase. Kappl Hitster bleibt unberührt.
drop function if exists public.th_create(int, int), public.th_join(text, text), public.th_state(text, uuid),
  public.th_start(text, uuid, int), public.th_answer(uuid, text), public.th_reveal(text, uuid), public.th_finish(text, uuid);
drop table if exists public.th_players, public.th_rooms, public.th_songs, public.th_clubs;
