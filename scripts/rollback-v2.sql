-- Entfernt nur Version 2 (ft2_). Die Version mit ft_ läuft danach unverändert weiter.
drop function if exists public.ft2_create(int, int, jsonb), public.ft2_join(text, text, text), public.ft2_team(uuid, text), public.ft2_state(text, uuid),
  public.ft2_start(text, uuid, int), public.ft2_answer(uuid, text), public.ft2_year(uuid, int), public.ft2_joker(uuid, text, text),
  public.ft2_reveal(text, uuid, text), public.ft2_finish(text, uuid), public.ft2_halle(),
  public.ft2_secs(public.ft2_rooms), public.ft2_blitz(public.ft2_rooms, int), public.ft2_finale(public.ft2_rooms, int);
drop table if exists public.ft2_players, public.ft2_rooms, public.ft2_hall;
alter table public.ft_titles drop column if exists year;
