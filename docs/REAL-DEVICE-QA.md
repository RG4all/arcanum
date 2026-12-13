# Physische Endgeräte und Netzwerke – P0 Release-Gate #24

Aus #17 ausgegliedert; **noch nicht ausgeführt**. ARCANUM bleibt Beta.
Identische Beta-Version, Commit, Regelwerk und Browser-/OS-Version notieren.
HTTPS, nur private Signalisierung, TURN optional mit eigenen Testzugangsdaten.

| ID | Geräte / Teilnehmer | Netz / ICE | Prüfung | Ergebnis |
|---|---|---|---|---|
| R01 | Desktop + Smartphone, 2 | gemeinsames WLAN, STUN aus | Standard-Runde, HUD/Chronik | OFFEN |
| R02 | Desktop + 2 Smartphones, 3 | WLAN / Mobilfunk, STUN an | Standard-Runde, Wertung | OFFEN |
| R03 | 6 physische Geräte | mindestens 2 Provider, STUN an | Standard-Runde, Chronik | OFFEN |
| R04 | Smartphone + Smartphone | unterschiedliche Provider, STUN an | Disconnect, Rejoin, Timeout | OFFEN |
| R05 | restriktives NAT falls vorhanden | optional TURN, eigene Zugangsdaten | Relay, Rejoin, Diagnose | OFFEN |
| R06 | Desktop Chromium | HTTPS online/offline | native Installation, Botrunde (#19) | OFFEN |
| R07 | Android Chromium | HTTPS online/offline | Installation, Update, Botrunde (#19) | OFFEN |
| R08 | iOS Safari | HTTPS online/offline | Home-Bildschirm, Start, Botrunde (#19) | OFFEN |

Pro Standard-Partie die korrekte Auflösung von Hierophant + Liebende, Kraft,
Mond, Turm, Tod und Hofkarten-Karma dokumentieren, sobald tatsächlich beobachtet.
Zusätzliche Runden bei fehlenden Effekten; kein fingierter Nachweis.
Öffentliche Chronik, Stiche, Karma und HUD vergleichen; bei Verbindungsverlust
Host-Pause, Rejoin innerhalb 180 s, keine doppelten Aktionen, Host-Abbruch testen.
Keine SDP-Codes, IP-Adressen, Tokens, TURN-Passwörter oder private Handkarten
in öffentlichen Nachweisen.

## Protokoll pro Durchführung

- Test-ID / Datum:
- Release / Commit / Regelwerk:
- Geräteklasse, OS / Browserversion:
- Teilnehmerzahl / anonymisierte Netztypen:
- STUN an/aus, TURN ja/nein, ICE-Kandidatentyp (host/srflx/relay):
- Regel-/Effektfälle:
- Öffentliche Sequenz, Stiche, Karma, Chronik identisch:
- Rejoin / Timeout / Installation:
- PASS / FAIL / NICHT GEPRÜFT:
- Anonymisierter öffentlicher HUD-Screenshot oder Ereignisprotokoll:

Fehler als reproduzierbares Bug-Issue dokumentieren. #24 erst nach realer
Abnahme schließen. Automatisierte #17-CI ist kein Ersatz. Keine verpflichtenden
eigenen Serverkosten. Keine Stable-Freigabe.

## Einladung per Raumlink (0.7.3-beta.1)

Vor R01–R05 Signaling nach [ROOM-LINKS.md](ROOM-LINKS.md) bereitstellen.
Einen Link an alle Gäste senden, ohne Offer/Answer-Kopieren beitreten lassen.
Je Teilnehmer Verbindung, Bereitschaft und Start messen. Fehler getrennt nach
Signaling (Raum voll/Server nicht erreichbar) und ICE (STUN/TURN) dokumentieren.
Keine echten Raumlinks oder SDP in öffentliche Logs. Alle physischen Tests bleiben OFFEN.
