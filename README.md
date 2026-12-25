# ⛷️ Kappl Hitster – Après-Ski Edition

Ein Partyspiel im Hitster-Stil für den Skiurlaub: Ein Admin-Gerät (Laptop, Box oder Handy) spielt bekannte Hits von den 50ern bis heute, dazwischen Schlager und Après-Ski-Klassiker. Alle anderen raten am eigenen Handy per Suche, welcher Song läuft, und danach, aus welchem Jahr er ist.

**Punkte pro Runde:** Song: Punkte = verbleibende Sekunden beim richtigen Tipp (Rundenzeit Standard 30 s – wer nach 8 s richtig liegt, bekommt 22 Punkte). Danach löst der Admin den Song auf und startet die Frage „Aus welchem Jahr ist der Song?“ (15 s, Song startet dafür neu). Den Modus der Jahr-Frage wählt der Admin beim Erstellen des Raums:

- **4 Jahre zur Auswahl:** Punkte = Restsekunden. Pro Spiel hat jeder zwei 50:50-Joker, die zwei falsche Jahre streichen.
- **Jahr eintippen:** 15 Punkte fürs exakte Jahr, pro Jahr daneben 3 weniger (ab 5 Jahren Abstand 0).

## So wird gespielt

1. **Admin** öffnet `/host`, wählt Rundenzahl und Zeit pro Song und erstellt einen Raum.
2. **Mitspieler** scannen den QR-Code oder öffnen die Startseite und geben den 4-stelligen Code und ihren Namen ein.
3. Der Admin startet die Runde: Der Song läuft auf dem Admin-Gerät, die Handys zeigen ein Suchfeld. Die Suche schlägt neben den Songs des Spiels auch beliebige andere Songs vor (`/api/search`, Deezer), damit man nicht nur aus der Songliste rät.
4. Wenn alle geantwortet haben oder die Zeit abgelaufen ist, wird aufgelöst: Song, Interpret, Erscheinungsjahr und der Punktestand.

## Musikquellen auf dem Admin-Gerät

- **Lokale Dateien** (Vorrang): „Lokale Musik laden“ in der Lobby. Die Dateien werden über den Dateinamen zugeordnet, also am besten `Interpret - Titel.mp3`.
- **Apple-Vorschau**: 30-Sekunden-Clip über die iTunes-Search-API (`/api/preview`, Vercel-Funktion mit Cache).
- **Spotify**: Jeder Song hat einen Direktlink zur Spotify-Suche, um den ganzen Song abzuspielen. Das ist auch der Fallback, wenn es keine Vorschau gibt.

## Technik

- Vite + React, deployed auf Vercel
- Supabase (Postgres + Realtime) für Räume, Spieler und Antworten
- Die Spiellogik läuft in Postgres-Funktionen (`create_room`, `join_room`, `start_round`, `submit_answer`, `reveal_round`, `finish_game`). Der aktuelle Song liegt in `room_secrets` und ist für Spieler nicht lesbar. Die Punkte werden serverseitig berechnet. Die Jahr-Frage steht in `scripts/year-question.sql` (Modus pro Raum in `rooms.year_mode`).

## Songliste ändern

`scripts/songs.txt` bearbeiten (`Jahr | Titel | Interpret`, Jahr = Erscheinungsjahr der Original-Single). Die falschen Jahre bei der Auswahl erzeugt die Datenbank (±12 Jahre um das richtige, nähere wahrscheinlicher). Die IDs beginnen bei 1001; die alten Walk-on-Songs bleiben nur für alte Räume inaktiv in der Datenbank. Danach:

```bash
npm run songs        # erzeugt src/songs.json und scripts/seed.sql
```

`scripts/seed.sql` anschließend im Supabase-SQL-Editor ausführen.

## Lokal starten

```bash
npm install
npm run dev
```

(Die Vorschau-API `/api/preview` läuft lokal nur mit `vercel dev`.)
