# Automatisierte Standard-Multiplayer-QA (#17)

Private Beta 0.7.2-beta.2, Regelwerk 0.6.2. Kein Stable-Release.

| Testbereich | Verfahren |
|---|---|
| 2/3/6 Sitze | Unabhängige Chromium-Kontexte, echte lokale WebRTC-Kanäle, vollständige Standard-Runde |
| Regelwerk | 24 deterministische vollständige Standard-Partien (8 Seeds pro Sitzanzahl), feste Reducer-Fixtures |
| Spezialeffekte | Hierophant + Liebende, Kraft, Mond, Turm, Tod und Hofkarten-Karma, explizite Ergebnisassertionen |
| Synchronität | Nach jeder Aktion öffentliche Projektion, Ereignisse und HUD-/Chronikwerte vergleichen; genau eine eigene Hand |
| Netzwerkfehler | 150 ms zusätzliche Verzögerung einer Action; eine absichtlich nicht gesendete Action, Gast-Reload, Pause, Rejoin und einmalige Anwendung |
| Host-Abbruch | Ende für alle Gäste nach explizitem Host-Reset |
| Datenschutz | Kein fremdes Blatt, Seed/RNG, Token oder verdeckte Mond-UID in öffentlicher Projektion; öffentliche HUD-Ausschnitte |

Die Browser-Matrix läuft separat je Sitzanzahl. Nur localhost, STUN aus, kein TURN.
Fehler-Instrumentierung auf Anwendungsschicht, keine IP-Paketverlust-/NAT-Emulation.
Produktionscode wird nicht instrumentiert. Zufällige Browserdeals werden durch
reproduzierbare Core-Fixtures ergänzt.

## Lokal ausführen

    npm ci
    npm test
    npm install --no-save --package-lock=false playwright
    npx playwright install chromium
    python3 -m http.server 8765 --bind 127.0.0.1
    node tests/standard-multiplayer-browser-qa.cjs 2
    node tests/standard-multiplayer-browser-qa.cjs 3
    node tests/standard-multiplayer-browser-qa.cjs 6

QA-Artefakte: öffentliche Sitznummern, Scores, Sequenz, Browserversion,
Ergebnis und HUD-Screenshots; keine Signal-Codes, IP-Adressen oder Zugangsdaten.
CI-Artefakte 14 Tage verfügbar. Bei Fehlern kein Merge.

#24 bleibt offen: physische Geräte, echte Provider/NATs, STUN/TURN, native
PWA-Installation. #19 (PWA) und #20 (Rechte) getrennt. Siehe
[REAL-DEVICE-QA.md](REAL-DEVICE-QA.md). Keine öffentliche Stable-/kommerzielle
Freigabe aus dieser CI ableiten.
