# 🎯 Walk-on Quiz – Darts-WM Edition

Ein Partyspiel im Hitster-Stil: Ein Admin-Gerät (Laptop, TV oder Handy) spielt die Walk-on-Songs der Darts-WM 2026/27, alle anderen raten am eigenen Handy per Suche, welcher Song läuft.

**Punkte pro Runde:** Song richtig = 5 / 4 / 3 Punkte (erstes / zweites / letztes Drittel der Zeit). Danach löst der Admin per Klick den Song auf (alle sehen Titel und ob sie richtig lagen) und startet dann für alle gemeinsam die Frage „Wer läuft dazu ein?“ (bis dahin läuft der Song weiter): 15 Sekunden, der Song läuft dabei nochmal von vorn, 4 Darts-Spieler zur Auswahl – richtig = 2 Punkte. Pro Spiel hat jeder zwei 50:50-Joker, die zwei falsche Spieler streichen.

## So wird gespielt

1. **Admin** öffnet `/host`, wählt Rundenzahl und Zeit pro Song und erstellt einen Raum.
2. **Mitspieler** scannen den QR-Code oder öffnen die Startseite und geben den 4-stelligen Code und ihren Namen ein.
3. Der Admin startet die Runde: Der Song läuft auf dem Admin-Gerät, die Handys zeigen ein Suchfeld. Die Suche schlägt neben den Walk-on-Songs auch beliebige andere Songs vor (`/api/search`, Deezer), damit man nicht nur aus der Walk-on-Liste rät.
4. Wenn alle geantwortet haben oder die Zeit abgelaufen ist, wird aufgelöst: Song, Interpret, welcher Darts-Profi dazu einläuft, und der Punktestand.

## Musikquellen auf dem Admin-Gerät

- **Lokale Dateien** (Vorrang): „Lokale Musik laden“ in der Lobby. Die Dateien werden über den Dateinamen zugeordnet, also am besten `Interpret - Titel.mp3`.
- **Apple-Vorschau**: 30-Sekunden-Clip über die iTunes-Search-API (`/api/preview`, Vercel-Funktion mit Cache).
- **Spotify**: Jeder Song hat einen Direktlink zur Spotify-Suche, um den ganzen Song abzuspielen. Das ist auch der Fallback, wenn es keine Vorschau gibt.

## Technik

- Vite + React, deployed auf Vercel
- Supabase (Postgres + Realtime) für Räume, Spieler und Antworten
- Die Spiellogik läuft in Postgres-Funktionen (`create_room`, `join_room`, `start_round`, `submit_answer`, `reveal_round`, `finish_game`). Der aktuelle Song liegt in `room_secrets` und ist für Spieler nicht lesbar. Die Punkte werden serverseitig berechnet.

## Songliste ändern

`scripts/walkons.txt` bearbeiten (`Spieler | Song | Interpret`). Gespielt werden nur die 100 bekanntesten Songs (Deezer-Popularität in `scripts/ranks.json`, neu ermitteln über `/api/ranks?from=0&n=40` usw.). Die Suche schlägt nur Songs vor, die mindestens so bekannt sind wie der unbekannteste Song im Spiel. Danach:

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
