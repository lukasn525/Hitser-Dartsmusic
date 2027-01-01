-- Entfernt alles vom Filmmusik-Quiz aus Supabase. Kappl Hitster und Torhymnen-Quiz bleiben unberührt.
drop function if exists public.ft_avatar(uuid, text), public.ft_create(int, int), public.ft_join(text, text), public.ft_state(text, uuid),
  public.ft_start(text, uuid, int), public.ft_answer(uuid, text), public.ft_reveal(text, uuid), public.ft_finish(text, uuid);
drop table if exists public.ft_players, public.ft_rooms, public.ft_songs, public.ft_titles;
