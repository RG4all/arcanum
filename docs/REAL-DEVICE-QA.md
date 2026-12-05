# P0 Abnahmeprotokoll – physische Endgeräte und Netze

Issue #17, zusätzlich Installationsabnahme #19. **Nicht ausgeführt**: Die
vorhandenen GitHub-Actions-Läufe sind Chromium-Simulationen/Browser-Tests, keine
Nachweise über reale NATs oder native Installation. Kein eigener Server erforderlich.

## Vorbereitung

Identisches Release (0.8.0-beta.1 / Commit notieren), Regelwerk 0.6.2, HTTPS,
Browser-Version und Betriebssystem je Gerät, private Verbindungscodes nur über
vertrauenswürdigen Kanal. Kein SDP, IP, Token, Passwort oder privates Blatt in
öffentlichen Protokollen. Optional TURN nur mit eigenen Testzugangsdaten.

## Matrix (alle Ergebnisse OFFEN)

| ID | Geräte / Teilnehmer | Netz / ICE | Prüfung | Ergebnis |
|---|---|---|---|---|
| R01 | Desktop + Smartphone, 2 | gemeinsames WLAN, STUN aus | Standard-Runde, HUD/Chronik | OFFEN |
| R02 | Desktop + 2 Smartphones, 3 | WLAN / Mobilfunk, STUN an | Standard-Runde, Wertung | OFFEN |
| R03 | 6 physische Geräte | mindestens 2 Provider, STUN an | Standard-Runde, Chronik | OFFEN |
| R04 | Smartphone + Smartphone | unterschiedliche Provider, STUN an | NAT, Verbindungsabbruch und Rejoin | OFFEN |
| R05 | restriktives NAT falls vorhanden | optional TURN, Nutzer-Zugang | Relay, Rejoin, Diagnostik | OFFEN |
| R06 | Desktop Chromium | HTTPS online/offline | native Installation, Start, Botrunde | OFFEN |
| R07 | Android Chromium | HTTPS online/offline | native Installation, Update, Botrunde | OFFEN |
| R08 | iOS Safari | HTTPS online/offline | Zum Home-Bildschirm, Start, Botrunde | OFFEN |

Pro Standard-Partie die korrekte Auflösung von Hierophant + Liebende, Kraft,
Mond, Turm, Tod und Hofkarten-Karma notieren, sobald tatsächlich aufgetreten.
Bei nicht gezogenen Effekten zusätzliche Runden spielen; keine vorgetäuschten
Nachweise. HUD/Chronik an allen Sitzen nach Stich/Rundenwertung vergleichen;
keine fremde verdeckte Karte offenlegen. Bei Disconnect: Host pausiert, Rejoin
desselben Sitzes innerhalb 180s mit neuem Code, keine doppelte Aktion. Host-Tab
schließen: keine Wiederherstellung versprechen.

## Kopiervorlage pro Durchführung

- Test-ID / Datum:
- Release / Commit / Regelwerk:
- Geräteklasse, OS und Browserversion (keine Seriennummer):
- Teilnehmerzahl / anonymisierte Netztypen (WLAN, Mobilfunk):
- STUN an/aus, TURN ja/nein, ICE-Kandidatentyp (host/srflx/relay):
- Regel-/Effektfälle beobachtet:
- Öffentliche Sequenz, Stiche, Karma, Chronik identisch:
- Rejoin / Timeout / Installation:
- PASS / FAIL / NICHT GEPRÜFT:
- Anonymisierter Screenshot oder öffentliches Eventprotokoll:

Ein Fehlschlag wird als eigenes reproduzierbares Bug-Issue dokumentiert. Keine
Freigabe von #17 vor vollständiger realer Abnahme. #19: physische Installations-
Abnahme als separaten noch offenen Punkt erfassen. Browser-CI separat verlinken.
