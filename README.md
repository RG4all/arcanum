# Arcanum

**Version 0.8.0-beta.1** · Browser-Beta

## Neu in 0.8.0-beta.1: PWA und Rejoin

Die Anwendung ist über HTTPS oder localhost installierbar. Der Service Worker lädt ausschließlich einen vollständigen, anhand der Git-Blob-Inhaltshashes verifizierten statischen Release-Satz. Nach erfolgreicher Installation einmal neu laden; danach funktionieren Bot-Partien ohne Netz. Browser-Schriften vom CDN sind optional und werden nicht durch den Service Worker gespeichert. WebRTC benötigt weiterhin eine erreichbare Gegenstelle; kein eigener Server.

Ein neues Release wird vorbereitet, ohne laufende Partien zu übernehmen. Für das Update alle ARCANUM-Tabs/Fenster schließen und erneut öffnen. Keine erzwungene Aktualisierung während einer Partie. Bei fehlerhafter Auslieferung bleibt die vorherige vollständige Version aktiv. Details: [PWA-Betrieb](docs/PWA.md) und [Rejoin-Protokoll](docs/REJOIN-PROTOCOL.md).

## 0.7.2-beta.2 – private Beta: automatisierte Multiplayer-Abnahme

Standard-QA prüft 2, 3 und 6 unabhängige Chromium-Browserkontexte mit vollständigen Runden, HUD-/Chronik-Gleichheit, privaten Projektionen, verzögerten/verlorenen Anwendungsnachrichten und Rejoin. Reproduzierbare Node-Simulationen ergänzen die gezielten Karteneffekte und mehrere vollständige Partien. Kein eigener Server, keine Stable-Freigabe.

Physische Geräte, unterschiedliche Internetprovider/NATs und native PWA-Installation sind ein separates [P0-Release-Gate (#24)](https://github.com/RG4all/arcanum/issues/24). Siehe [QA-Spezifikation](docs/MULTIPLAYER-QA.md) und [Realgeräte-Protokoll](docs/REAL-DEVICE-QA.md). Die PWA-Implementierung (#19) bleibt bis zur technischen und physischen Abnahme in Beta; die Rechtefreigabe (#20) ist separat offen.

## Verbesserter Standard-Modus und Multiplayer-HUD (0.7.2-beta.1)

- **Klar verständliche Stichbewertung:** Die bisherigen Zahlen `4`, `−494`, `205` und `5000` sind interne Sortierschlüssel, keine Kartenpunkte. Im Online-Tisch stehen nun Kartenwert und **wirksame Stichregel** (Trumpf, Fremdfarbe, Kraft, Orakel, Hierophant) statt dieser künstlichen Rangzahlen. Der tatsächliche Stichsieger wird weiterhin vom gemeinsamen Regelkern berechnet.
- **Regelwerk 0.6.2:** Das Orakel **Die Liebenden** teilt Stiche auch dann zwischen den verbundenen Sitzen, wenn der Hierophant im Stich liegt. Jede Person erhält ihren **eigenen** Hofkarten-Segen (nicht den der Partnerperson); bei Hierophant entfallen solche Sondereffekte. Er annulliert nur Karten-Sondereffekte, nicht Orakel. Dasselbe gilt für die bereits korrigierten Rad-/Herrscherin-Orakel.
- **Neues Multiplayer-HUD:** Pro Person eigene Karte mit Name, aktuellem Zug, angesagter Vision, gewonnenen Stichen, Karma, Restkarten und Fortschritt. Responsive von 2 bis 6 Teilnehmenden.
- **Öffentliche Partie-Chronik:** Host und Gäste sehen identische sequenzierte Ereignisse (Runde, Gebote, ausgespielte Karten, Stichgewinn, Effekte, Hohepriesterin, Rundenwertung). Verdeckt ausgespielte Mondkarte bleibt bis zur Stichauflösung verborgen. Maximal 180 Einträge pro laufender Sitzung, rein im Arbeitsspeicher.
- **Tests:** vollständige Standardrunden mit 2, 3 und 6 Sitzen über simulierte DataChannels; Unit-Tests für Rangauslegung, Orakel und Protokollprivatsphäre sowie Chromium-End-to-End mit HUD/Chronik.
- **Fahrplan:** [docs/ROADMAP-ONLINE.md](docs/ROADMAP-ONLINE.md) mit kostenlosen MVP-Meilensteinen, technischen Gates und späterer Monetarisierung.

**Neue Oberfläche (0.7.1-beta.1):** Vier klar getrennte Bereiche in der Hauptnavigation: Lokal/Bots, Multiplayer, Kodex & Stochastik, Wertung. Desktop, Tablet und Smartphone besitzen eine responsive Navigation. Hinweiskarten berücksichtigen den aktiven Spielmodus.

**Standard-Regelkorrektur (Regelversion 0.6.1):** Der Hierophant schaltet Sonderkarteneffekte aus, **nicht** den Stichgewinn. Die stärkste reguläre Karte erhält weiterhin den Stich; die Rundenorakel bleiben aktiv. Der Online-Tisch erklärt Gewinner, Gewinnkarte und das wirksame Vergleichsverfahren; interne Sortierschlüssel sind nicht mehr als Kartenrang ausgewiesen.

**Öffentliche WebRTC-Verbindungen:** STUN stellt nur erreichbare Adressen bereit; es ist kein Relay. Die neue ICE-Diagnose zeigt lokale/STUN-/TURN-Kandidaten und Verbindungsfehler. Als optionaler Fallback können die Teilnehmer eigene TURN-Zugangsdaten eingeben; die Anwendung stellt keinen kostenpflichtigen Server und speichert diese Daten nicht. Bei restriktiven NATs kann ein TURN-Relay notwendig sein.

Ein atmosphärisches Tarot-Stichspiel im Browser: Biete auf deine Stiche, spiele gegen Bots, erkunde alle **78 Karten** im Kodex, wähle zwischen den Regelwerken **Turbo**, **Standard** und **RAW – Die Nackte Zahl** und trete an einem von zehn Ritualorten an.

## Privater WebRTC-Multiplayer (0.7.0-beta.1)

**Neu:** Eigenständige private Online-Lobby mit direkter Browser-zu-Browser-Verbindung und vollständig spielbarem Online-Kartentisch für **2–6 Menschen**. Bestehender Offline-/Bot-Modus bleibt erhalten.

### Private Partie ohne eigenen Server starten

Voraussetzungen: aktuelle Desktop-/Mobile-Browser mit WebRTC und `https://` oder `http://localhost`. Die HTML-Anwendung kann lokal mit `python3 -m http.server 8000` bereitgestellt werden; zum Test auf zwei Geräten benötigt jedes Gerät Zugriff auf eine HTTPS-Adresse der statischen Anwendung (z. B. GitHub Pages).

1. **Host:** Im Abschnitt „Privater Online-Tisch“ Namen, 2–6 Plätze und Modus wählen; „Raum erstellen“, danach „Neue Einladung erzeugen“.
2. **Gast:** Einladungs-Code vom Host erhalten, im Feld „Empfangener Signalcode“ einfügen und auf „Einladung beitreten“ klicken. Den neu erzeugten **Antwort-Code** zurücksenden.
3. **Host:** Antwort ins Eingabefeld übernehmen und „Antwort übernehmen“ wählen. Auf die Verbindung warten.
4. Für jeden weiteren Gast wiederholt der Host Schritt 1 **„Neue Einladung erzeugen“**; eine Einladung gehört genau zu einem Verbindungsplatz.
5. Alle Gäste wählen „Bereit“, dann startet der Host bei vollständig besetzter Lobby die Partie.
6. Gebote und Karten werden im eigenen Online-Tisch gespielt. Der Host bestätigt die Züge; jeder Gast sieht nur seine eigene Hand. Nach jeder Runde schaltet der Host weiter.

**Signaling:** Die Texte enthalten SDP und ICE-Kandidaten, einschließlich möglicher IP-Adressen. Sie sind nur für eingeladene Personen bestimmt. Der optional aktivierte öffentliche STUN-Dienst (`stun.l.google.com:19302`) ist ein Fremddienst und kann Verbindungsmetadaten sehen. Ohne STUN funktionieren Verbindungen typischerweise nur bei passenden lokalen Netzwerkbedingungen. **Kein TURN und kein eigener Server:** Einige NAT-/Firewall-Kombinationen sind nicht erreichbar. TURN-/Signalisierungsserver, Accounts, Reconnect, Chat, Ranked und Host-Wechsel sind bewusst noch nicht enthalten.

Die private P2P-Partie ist **ungewertet**: Der Host besitzt alle Karten und kann theoretisch manipulieren. Für faire Ranglisten benötigen wir später einen serverautoritativen Dienst.

### Technische Dateien

- `js/net/webrtc.js`: WebRTC-DataChannel, vollständig gesammelte ICE-Kandidaten und manuelles Offer/Answer-Signaling.
- `js/net/private-room.js`: Host-Lobby, Ready-Status, Zugsynchronisation, Client-Identitätsbindung pro DataChannel und private Snapshots.
- `js/net/online-ui.js`: eigenständige responsive Online-Oberfläche neben der bisherigen Offline-Arena.
- `tests/private-room.test.cjs`: 2-/6-Spieler-Test, Nachrichtenvalidierung und Zustandsvertraulichkeit.
- `tests/p2p-browser-smoke.cjs`: reale Chromium-Peer-Verbindung mit vollständig gespielter RAW-Runde auf Desktop- und Mobile-Viewport.

## Multiplayer-Core (0.7.0-beta.1)

Die Browser-Engine verwendet über `js/core/legacy-adapter.js` einen DOM-freien Reducer für Spielzustandsübergänge. Menschliche und Bot-Aktionen laufen über dieselbe Command-Validierung. Der bisherige Spielmodus gegen Bots bleibt erhalten; **die damalige Core-Migration war noch ohne Netzwerkverbindung, Lobby und PWA-Installation**.

- Entscheidungen: [ADR 0001](docs/adr/0001-multiplayer-architecture.md) (Hybrid-P2P) und [ADR 0002](docs/adr/0002-multiplayer-core-migration.md) (Core-Migration).
- Kernmodule: `js/core/game-state.js`, `game-commands.js`, `game-reducer.js`.
- Versionierter Spielstand, Seed-basierte Zufallsfolge und Empfänger-spezifische Snapshots.
- Keine laufenden Serverkosten: der Spielkern läuft vollständig im Browser.
- Tests: `npm test` (243 Tests, darunter 144 deterministische Paritätsfälle) und realer Chromium-Smoke-Test für Desktop und Mobile-Viewport über GitHub Actions; zusätzlich `node --check`.

**Lizenzhinweis:** `LICENSE` enthält GPL-2.0-Text, während das Paket ISC ausweist. Ein erster, ausdrücklich unvollständiger Befund steht in [docs/LICENSING-AUDIT.md](docs/LICENSING-AUDIT.md). Die kommerzielle Rechteklärung steht weiter aus; keine kommerzielle Freigabe ist erteilt.

## Was diese Version bringt

- **Drittes Regelwerk: RAW – Die Nackte Zahl.** Neben Turbo und Standard steht **RAW – Die Nackte Zahl** bereit: das **komplette 78-Karten-Deck** (Große und Kleine Arkana), keine Orakel, keine Sonderkarten, keine Kartenfunktionen. Die Wertigkeit ist eindeutig: **Jede Große Arkana schlägt jede Kleine Arkana**; unter Großen Arkana zählt allein die Zahl 0–XXI (IV schlägt II, der Narr ist die niedrigste), unter Kleinen Arkana gewinnt die höchste Karte der angespielten Farbe (Ass 14,5). Bedienpflicht wie im Turbo, Trümpfe jederzeit erlaubt. Fünf Runden, Wertung wie im Turbo.
- **Zehn begehbare 3D-Ritualorte.** Jede Bühne ist eine eigene Architektur aus Three.js-Primitiven – Apsis und Sternrosette im Sanctum, Wurzelkreis im Hain, Armillarsphäre auf dem Himmelsgrat, Korallenpfeiler in der Tiefenströmung, Glutofen in der Phönixschmiede, Eisprismen im Nordlicht. Dazu prozedurale Materialien (Marmor, Moos, Sand, Eis, Wasser), Lichtstimmungen, Nebel, Partikel und drei Himmelswelten – **Sternendom**, **Schwebeinseln** und **Sternenorbit** – zwischen denen sich live wechseln lässt.
- **Zwölf gezeichnete Charaktere.** `js/avatars.js` rendert Porträts als deterministisches SVG: Gesicht, Iris, Brauen, Robe mit Kragen und Stickerei, sechs Frisuren, Kapuzen und Schleier, Kopfbedeckungen von Diadem bis Krone und zwölf eigene Sigille. Jede Figur hat ihren eigenen Farbklang; `paletteOf()` leitet daraus Hauttöne, Robentiefe und Iris ab – dieselbe Figur bleibt überall erkennbar, und nichts wird nachgeladen.
- **Hinweiskarte statt Tooltip.** Fährt die Maus über Kacheln, Orte, Karten oder Bedienelemente, beschreibt ein Overlay **was es ist** (Kurzbeschreibung) und **was es tut** (Funktion) – deutsch, vollständig tastaturzugänglich und mit `aria-describedby` verbunden.
- **Vollständiges Deck mit eigener Kartenkunst.** Alle 78 Karten (22 Große Arkana, 4 Farben × Ass bis König) werden prozedural als geschichtetes SVG gerendert – 22 individuelle Arkana-Motive, 16 Hofkarten-Figuren, Punktbilder von Ass bis Zehn, gestaltete Rückseite. Keine Bilddateien, keine Emoji, kein CDN für Grafiken.
- **Karten-Kodex, sinnvoll sortiert.** Große Arkana 0–XXI zuerst, danach Stäbe, Kelche, Schwerter und Münzen – jeweils Ass bis König. Suche, sechs Filter, drei Sortierungen und ein Detaildialog mit Symbolik, Rangwert und Regeltext.
- **Großes, gut lesbares HUD.** Karmawert in Großschrift mit Tabellenziffern, Vision/Stiche/Hand als Kennzahlen, Gegnerkarma, Stichbilanzen, Orakel und Phasenband – kontrastreich und auf jeder Breite lesbar.
- **Gerenderte Animationen.** Kartenflug per Bézierkurve mit Geisterkarte, gestaffelte Stichauslage, Treffer-Effekt beim Stichentscheid, zählende Karmawerte, Federphysik und Konfettiregen auf dem Podium. Alles respektiert `prefers-reduced-motion`.
- **Sortierte Hand und lesbare Karten.** Die eigene Hand wird automatisch sinnvoll sortiert (Trümpfe absteigend, danach Stäbe, Kelche, Schwerter, Münzen – je Ass zuerst), Karten sind echte Schaltflächen mit Tooltip und der verdeckte Mond zeigt eine eigene Rückseite.
- **Getrennter Regelkern.** Die komplette Spielmathematik liegt in `js/rules.js` als DOM-freie, testbare Domäne – dieselbe Formel für Partie, Wertungsrechner und Tests.

![Das vollständige Deck](docs/deck-preview.jpg)

## Spielidee

Zwei bis sechs Spielende sagen voraus, wie viele Stiche sie gewinnen (**Vision**). Wer anspielt, legt die zu bedienende Farbe fest; Trümpfe sind immer erlaubt. Höchster Trumpf gewinnt, sonst die höchste Karte der angespielten Farbe – das Ass zählt dabei 14,5. Exakte Visionen zahlen Karma, Abweichungen kosten.

Drei Regelwerke stehen bereit:

| | Turbo | Standard | RAW – Die Nackte Zahl |
| --- | --- | --- | --- |
| Runden | 5 | 7 | 5 |
| Karten pro Runde | 5 … 9 | 7 … 13 | 3 … 7 |
| Deck | 78 Karten | 78 Karten + 5 Orakel | 78 Karten (Große und Kleine Arkana) |
| Orakel & Schicksal | – | volle Wirkung | keine – es gibt keine Kartenfunktionen |
| Stichermittlung | Trumpf schlägt Farbe; Spezialregeln (Narr, Turm u. a.) | wie Turbo, plus Orakel | Große Arkana schlägt jede Kleine Arkana; unter Trümpfen 0–XXI, unter Farbkarten die angespielte Farbe – keine Sonderkarten |
| Bedienpflicht | Trumpf immer erlaubt | wie Turbo | wie Turbo |
| Unterbieten | −10 je Stich | −15 je Stich | −10 je Stich |
| Hofkarten-Segen | – | +1 bis +4 Karma je gewonnener Hofkarte | – |

Details, Sonderfälle und die vollständige Punktemathematik stehen in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) und [docs/RULES.md](docs/RULES.md).

## Die zehn Orte

1. **Sanctum der Sieben Siegel** – Marmorsanktuarium mit Apsis, Arkaden und Sternrosette.
2. **Hain der Wurzelchronik** – uralter Baum, Wurzelkreis, Moossteine und Samenlicht.
3. **Observatorium am Himmelsgrat** – offene Gipfelsternwarte mit Armillarsphäre und Fernrohr.
4. **Bibliothek der Nachtflügel** – mehrstöckige Galerien, Buchregale, Leitern und Spitzbögen.
5. **Abtei der Tiefenströmung** – versunkene Abtei mit Korallenpfeilern, Glasfenster und Lichtstrahlen.
6. **Sonnenpalast der Glasdünen** – Sandsteinhof mit Hufeisenarkaden, Mosaiken, Palmen und Wasserbecken.
7. **Mondkloster der stillen Gezeiten** – Mondtor, Torii, Kiesgarten und spiegelnder Teich.
8. **Schmiede des Phönix** – Basaltgewölbe, Glutofen, Ambosse, Ketten und Lavaadern.
9. **Kristallhalle des Nordlichts** – Kathedralraum aus Eisprismen, Spitzbögen und Nordlichtern.
10. **Hängende Gärten der Äonen** – schwebende Terrassen, Brücken, Pergola und Wolkenmeer.

## Start

Voraussetzung: ein moderner Browser mit JavaScript. WebGL wird für die 3D-Bühne benötigt; ohne WebGL bleibt das Kartenspiel vollständig bedienbar. Die Kartenkunst wird im Browser erzeugt und braucht keine Verbindung.

```sh
python3 -m http.server 8000
```

Dann `http://localhost:8000/arcanum_tarot_browsergame_codex.html` öffnen. Die HTML-Datei kann auch direkt geöffnet werden. Es gibt keinen Build-Schritt und keinen Paketmanager.

Chart.js und Three.js liegen einbettbar unter `vendor/` und werden lokal geladen – das Spiel funktioniert damit **vollständig offline**. Nur die Schriften kommen von einem CDN; fallen sie aus, greift eine Serifenschrift. Ohne WebGL bleibt das Kartenspiel bedienbar, die Bühne zeigt dann einen ruhigen Platzhalter.

## Prüfen

```sh
node --test tests/*.test.cjs
```

Die Tests laufen ohne Browser und prüfen Kartenregister, alle 78 SVG-Motive, Kodex-Sortierung und -Filter, jede Regel und jeden Spezialeffekt, die Wertungsformel (auch gegen die Engine), Determinismus per Seed, die hypergeometrische Wahrscheinlichkeit, die Animationsmathematik, die Manifeste der zehn Orte und drei Welten, alle zwölf Avatar-Porträts samt Palette und Sigillen, die Vollständigkeit der Hinweiskarte, die RAW-Regeln (reiner Zahlenwertrang, Bedienpflicht-Ausnahme, 22-Karten-Trumpfdeck) sowie die Konsistenz von HTML-IDs, CSS-Breakpoints und Versionsangaben (77 Tests).

Zusätzlich im Browser prüfen: schmales Hochformat, Tablet, Desktop und breiter Monitor; Navigation öffnen, Hand horizontal durchsehen, bieten und Karten spielen, alle zehn Orte wechseln, Modus wechseln, Kodex durchsuchen, Karten-Dialog per Tastatur schließen, Neustart während eines Bot-Zugs.

## Projektstruktur

```text
arcanum_tarot_browsergame_codex.html  Einstieg, semantische Oberfläche, HUD
css/arcanum.css                       Designsystem, Kartenkunst, HUD, Responsive
js/cards.js                           Kartenregister (78 Karten), Effekte, Kodex-Abfragen
js/card-art.js                        Prozeduraler SVG-Renderer für alle Kartenmotive
js/rules.js                           Regelkern: Rangordnung, Züge, Wertung, Stochastik
js/animations.js                      Federphysik, Kartenflug, Karmazähler, Partikel
js/worlds.js                          Manifest: zehn Orte, drei Welten, zwölf Avatare, Hinweistexte
js/avatars.js                         SVG-Porträt-Engine: Gesichter, Roben, Frisuren, Sigille
js/scene3d.js                         Zehn 3D-Architekturen, Materialien, Licht, Kamera, Figuren
vendor/three/three.min.js             Three.js r128 (lokal, offline nutzbar)
vendor/chart/chart.umd.js             Chart.js 4.4.8 (lokal, offline nutzbar)
js/engine.js                          Zustandsmaschine, Bot-Züge, HUD- und UI-Updates
js/app.js                             Modus, Regelwerk, Kodex, Diagramm, Rechner, Events
README.md                             Einstieg und Entwicklungsablauf
CHANGELOG.md                          Versionshistorie
docs/ARCHITECTURE.md                  Architektur, Datenmodell und Spielmathematik
docs/RULES.md                         Regelnachschlagewerk mit Sonderfällen
tests/game.test.cjs                   Automatisierte Tests für alle Schichten
LICENSE                               GPL-2.0-Lizenztext
```

## Mitwirken und Versionierung

Änderungen klein halten, die Verantwortlichkeiten der Dateien beibehalten, Tests ausführen und sichtbare Änderungen im Changelog dokumentieren. Regeln ändern sich **nur** in `js/rules.js` – dort liegen alle Wertungskonstanten, und `RULESET_VERSION` wird bei Regeländerungen erhöht. Versionen folgen [Semantic Versioning](https://semver.org/lang/de/): MAJOR für inkompatible Änderungen, MINOR für kompatible Funktionen, PATCH für Fehlerkorrekturen. Die laufende Version steht im `version`-Meta-Tag der HTML-Datei, im Changelog-Kopf und im README; ein Test prüft die Übereinstimmung.

Für einen späteren MMO-Betrieb ist der Regelkern bereits frei von DOM und Rendering und kann als serverautoritäre Domäne dienen; Spielstände besitzen ein versioniertes Schema (`STATE_SCHEMA_VERSION`). Lizenz: siehe [LICENSE](LICENSE).

### Drittkomponenten und Rechtefreigabe

Die Original-Lizenzhinweise und die Build-Abhängigkeiten sind in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) dokumentiert. Die ARCANUM-Eigenlizenz (GPL-2.0/ISC) und kommerziellen Asset-Rechte bleiben bis zur schriftlichen Freigabe offen; siehe [Lizenz-Audit](docs/LICENSING-AUDIT.md).
