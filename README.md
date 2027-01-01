# 🎬 Filmmusik-Quiz

Eine Titelmusik läuft, alle wählen am Handy aus 4 Filmen oder 4 Serien.

Eigenständiger Branch, abgeleitet von `torhymnen-quiz`: bitte nicht mit `main` (Kappl Hitster) zusammenführen.

- `src/titel.js`: Filme und Serien mit Suchbegriffen für die Vorschau-Clips (IDs wie in der Tabelle `ft_songs`)
- `scripts/setup-v2.sql` und `scripts/rollback-v2.sql`: aktuelle Spielversion mit Extras, alles mit `ft2_` am Anfang
- `scripts/setup.sql`: Tabellen und Funktionen in Supabase, alle mit `ft_` am Anfang
- `scripts/rollback.sql`: entfernt sie wieder
