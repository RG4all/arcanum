# Architektur, Datenmodell und Spielmathematik

Diese Datei beschreibt, **wie** Arcanum gebaut ist: Schichten, Datenmodell, Regelkern, Darstellung und die Grenzen der aktuellen Beta. Die reine Spielregel-Nachschlage hilft [RULES.md](RULES.md).

## 1 · Schichten und Verantwortlichkeiten

Die Oberfläche ist eine statische Browser-Beta ohne Build-Schritt. HTML und Darstellung sind getrennt; die JavaScript-Module werden als klassische Skripte in fester Reihenfolge geladen und hängen nur über wenige, dokumentierte globale Objekte zusammen.

```
arcanum_tarot_browsergame_codex.html
        │  lädt in dieser Reihenfolge
        ▼
js/cards.js      → ArcanumCards   Daten: 78 Karten, Effekte, Kodex-Abfragen
js/card-art.js   → ArcanumCardArt Kunst: SVG-Renderer für Vorder-/Rückseite
js/rules.js      → ArcanumRules   Regeln: Rangordnung, Züge, Wertung, Stochastik
js/animations.js → ArcanumFx      Effekte: Feder, Kartenflug, Zähler, Partikel
js/scene3d.js    → GameEngine3D   Bühne: Three.js-Orte, Materialien, Avatare
js/engine.js     → GameEngine     Ablauf: Zustandsmaschine, Bot-Züge, HUD
js/app.js        → (IIFE)         UI: Modus, Kodex, Diagramm, Rechner, Events
```

**Abhängigkeitsrichtung (wichtig):** `cards → card-art → rules → animations → scene3d → engine → app`. Die Daten- und Regelschichten (`cards.js`, `card-art.js`, `rules.js`) kennen **kein DOM und kein Three.js**. Nur `engine.js`, `app.js` und `scene3d.js` greifen auf das Dokument zu. Dadurch laufen alle Tests in Node ohne Browser.

| Datei | DOM? | Rendering? | Testbar ohne Browser |
| --- | --- | --- | --- |
| `js/cards.js` | nein | nein | ja |
| `js/card-art.js` | nein | erzeugt SVG-String | ja |
| `js/rules.js` | nein | nein | ja |
| `js/worlds.js` | nein | nein | ja |
| `js/avatars.js` | nein | erzeugt SVG-String | ja |
| `js/animations.js` | optional | Canvas/Transform | Mathematik ja |
| `js/engine.js` | ja | indirekt | ja (DOM-Stub) |
| `js/app.js` | ja | ja | nein |
| `js/scene3d.js` | ja | WebGL | Manifest, Layout und Kamera ja |

### Namenskonventionen

- **Karten** sind eingefrorene Objekte (`Object.freeze`) mit `uid` als einziger Identität. `uid` ist `major-<0…21>` oder `minor-<Farbe>-<1…14>`.
- **Reine Funktionen** liegen in `rules.js`/`card-art.js` und geben neue Werte zurück, statt Zustand zu verändern.
- **Zustand** liegt ausschließlich in `GameEngine` (Partie) bzw. `app` (Oberfläche).
- **Darstellung** schreibt nur in benannte DOM-Knoten; jede ID existiert genau einmal im HTML (per Test geprüft).

## 2 · Datenmodell der Karten

`ArcanumCards.TAROT_DECK` enthält 78 sortierte Karten.

```js
{
  uid: 'minor-Kelche-13',   // eindeutige Kennung
  name: 'Königin der Kelche',
  group: 'cups',            // 'major' | 'wands' | 'cups' | 'swords' | 'pentacles'
  isTrump: false,
  suit: 'Kelche', suitKey: 'cups', element: 'Wasser',
  rank: 13, rankName: 'Königin', index: 'D',
  court: 'queen',           // null | 'page' | 'knight' | 'queen' | 'king'
  value: 13,                // Vergleichswert, Ass = 14,5
  courtKarma: 3,            // Hofkarten-Segen (Standard)
  icon: 'cup', art: 'cup', palette: 'cups',
  keywords: [...], upright: '…',
  effectUid: null,          // Verweis in EFFECTS oder null
  desc: '…'                 // Kurztext für Tooltip/Chronik
}
```

Große Arkana tragen zusätzlich `trumpNum` (0–21), `numeral` (`'0'`, `'I'` … `'XXI'`), `english` und `shortName`. **Der Narr hat den Sonderwert `value: 0`**, damit er auch im reinen Zahlenmodell (z. B. unter dem Rad) als schwächste Karte behandelt wird; die eigentliche Regel „verliert gegen alles“ steht zusätzlich im Rangierer.

### Effektregister

`ArcanumCards.EFFECT_LIST` ist die einzige Quelle der 17 Kodex-Effekte (3 Turbo-Schlüsselkarten, 9 Schicksalskarten, 5 Orakel). Jeder Eintrag hat `uid`, `type` (`turbo|schicksal|orakel`), `mode` (`both|standard`), `title`, `text` (Regeltext) und `short` (Kurzfassung für Karten und HUD). `ORACLE_UIDS` leitet die fünf Orakel für die Rundenauswahl ab.

Die verdeckte Karte des Mondes (`ArcanumCards.CONCEALED_CARD`) ist **keine** Deckkarte, sondern ein vollständiger Darstellungsplatzhalter mit eigener `uid` (`concealed-moon`), Palette und dem Flag `concealed`. Dadurch laufen Kartenkunst und Markup ohne Sonderpfad; `ArcanumCardArt.face` zeichnet für sie die Rückseite.

`sortHand(cards)` sortiert die Spielerhand anzeigefreundlich: Trümpfe absteigend (XXI … 0), danach die Farben in Kodex-Reihenfolge, innerhalb einer Farbe absteigend nach Rangwert.

Hofkarten haben **keinen** `effectUid`: Ihr Effekt (Hofkarten-Segen) ist ein einfacher Karmawert je Rang und liegt als `courtKarma` direkt an der Karte.

### Kodex-Abfragen

`filterCodexCards({ search, filter, sort })` bedient die Oberfläche:

- **Sortierung:** `canonical` (Große Arkana 0–XXI, danach Stäbe/Kelche/Schwerter/Münzen je Ass → König), `alpha`, `effect` (Effektkarten zuerst).
- **Filter:** `all`, `majors`, `courts`, `effects`, `oracles`, `schicksal`, `standard`, `turbo`, `wands`, `cups`, `swords`, `pentacles`.
- **Suche:** Name, englischer Name, Symbolik, Farbe und Kartentext.

## 3 · Kartenkunst

`ArcanumCardArt.face(card)` erzeugt pro Karte ein eigenständiges SVG (viewBox `0 0 240 400`) in fünf Schichten:

1. **Grundfläche** – Palettengradient, deterministischer Sternenstaub (FNV-1a-Seed aus der `uid`), Vignette.
2. **Rahmen** – doppelte Goldlinie, vier Eckfleurons, Nummernkartusche, Kopf- und Fußzeile.
3. **Bildfeld** – Strahlenkranz, Halo, Sigillring.
4. **Motiv** – 22 handgezeichnete Arkana-Szenen, 4 Hofkarten-Figuren mit Farbemblem oder Punktbild (Ass groß, 2–10 im Raster).
5. **Schrift** – Kartentitel, Schlüsselwort, Effektmarke.

![Vorschau des vollständigen Decks](deck-preview.jpg)

*Alle 78 Kartenmotive, gerendert aus `ArcanumCardArt.face()` (Zeilen: Große Arkana 0–XXI, Stäbe, Kelche, Schwerter, Münzen).*

Farben stammen aus neun Paletten (`aether`, `lunar`, `solar`, `infernal`, `verdant`, `wands`, `cups`, `swords`, `pentacles`). Weil alle Motive aus denselben Bausteinen (`SYMBOLS`, `haloLayer`, `frameLayer`) entstehen, bleibt die Kunst konsistent und ist gleichzeitig vollständig datengetrieben – ein Test prüft, dass alle 78 Vorlagen einmalig und frei von `NaN`/Emoji sind.

## 4 · Regelkern (`js/rules.js`)

Alle Spielregeln sind reine Funktionen. `RULESET_VERSION` wird bei jeder Regeländerung erhöht.

| Funktion | Aufgabe |
| --- | --- |
| `CONFIG` | Alle Regelparameter (Spielerzahl, Modi, Wertung, Rangschalter) an einer Stelle |
| `cardsPerPlayer(mode, round, playerCount)` | Rundengröße (Turbo 4+n, Standard 6+n, RAW 2+n); `playerCount` bleibt aus Kompatibilitätsgründen Teil der Signatur |
| `createRng(seed)` | deterministischer Zufall (mulberry32) für reproduzierbare Partien |
| `shuffle`, `createDeck`, `deal` | Mischen, Deck, Verteilung ohne Mutation – in allen Modi das vollständige 78-Karten-Deck (`createRawDeck` ist ein Alias) |
| `pickOracle(rng)` | Orakel der Runde (nur Standard) |
| `createRanker({ leadSuit, oracleUid, cancelled, maxMinor, mode })` | Rangfunktion eines Stichs (`mode: 'raw'`: Trumpf > Farbe, ohne Sonderfälle) |
| `legalCardIndices(hand, ctx)` | Bedienpflicht, Kraftverbot, Teufelszwang (RAW: nur Bedienpflicht, Trümpfe jederzeit) |
| `describeConstraint` | Klartext-Hinweis für die Oberfläche |
| `resolveTrick(trick, ctx)` | Stichauswertung inklusive aller Effekte |
| `courtKarmaOf` | Hofkarten-Segen |
| `scoreRound({ mode, bid, won, oracleUid, courtKarma })` | Rundenwertung |
| `chanceOfAtLeastOneTrump`, `expectedTrumps` | hypergeometrische Stochastik |
| `validateDeck` | Datenintegrität (Deckgröße, Eindeutigkeit, Effektverweise) |

### Rangordnung in einer Zeile

`createRanker` liefert einen Zahlenwert; die höchste Zahl gewinnt:

| Situation | Rangwert |
| --- | --- |
| Narr (0), nicht annulliert | `−1000` (verliert immer) |
| Kraft (XI), nicht annulliert | `5000` (gewinnt alles) |
| Magier (I) | `maxMinor + 0,5` (unter dem Rad: `100 + 15 − maxMinor + 0,5`) |
| Rad des Schicksals aktiv | Kleine Arkana `100 + (15 − value)`, Große `22 − trumpNum` |
| Übrige Große Arkana | `200 + trumpNum` |
| Herrscherin aktiv, Kelche | `100 + value` (niedere Trümpfe) |
| Kleine Arkana der angespielten Farbe | `value` (Ass 14,5) |
| Kleine Arkana anderer Farbe | `−500 + value` (wertlos) |
| RAW – Die Nackte Zahl (`mode: 'raw'`) | Große Arkana `200 + trumpNum` (auch Narr, Magier, Kraft), angespielte Farbe `value`, andere Farbe `−500 + value` – keine Sonderfälle |

Sonderfälle in `resolveTrick`: Der Narr entthront die Welt, wenn er **unmittelbar** nach ihr fällt (und keine Kraft im Stich liegt). Der Turm vernichtet den Stich (`won = 0`), der Tod halbiert ihn (`won = 0,5`), der Turm hat Vorrang. Der Hierophant setzt `cancelled = true` und schaltet alle Karteneffekte ab – Orakel bleiben aktiv.

### RAW – Die Nackte Zahl (dritter Modus)

RAW ist die radikale Reduktion neben Turbo und Standard: das **komplette 78-Karten-Deck** (22 Große + 56 Kleine Arkana), **keine Orakel**, **keine Sonderkarten**, **keine Kartenfunktionen**. `deal` teilt `2 + Rundennummer` Karten (3–7) aus dem gemischten Volldeck. Die Wertung entspricht dem Turbo (`−10` je Abweichungsschritt, Null `±50`), ohne Hofkarten-Segen und ohne Stern.

Die Wertigkeit ist eindeutig und dreistufig: **Jede Große Arkana schlägt jede Kleine Arkana.** Unter Großen Arkana entscheidet allein die Zahl 0–XXI (der Narr ist die niedrigste Große Arkana, Magier und Kraft sind gewöhnliche Trümpfe ihrer Zahl). Unter Kleinen Arkana gewinnt die höchste Karte der angespielten Farbe (Ass 14,5 > König 14 > … > 2); andere Farben sind wertlos.

Im Regelkern greift RAW auf drei Stellen durch, ohne den Turbo-/Standard-Pfad zu verändern: `createRanker` liefert bei `mode: 'raw'` `200 + trumpNum` für Große Arkana und den Farbwert für bediente Kleine Arkana – ohne Narr-, Magier-, Kraft- oder Orakelsonderfälle; `legalCardIndices` kennt in RAW nur die Bedienpflicht (Trümpfe jederzeit erlaubt; Kraftverbot, Teufelszwang und Herrscher-Freiheit werden ignoriert); `resolveTrick` schaltet in RAW sämtliche Sonderfälle ab: keine Narr-Entthronung der Welt, kein Turm, kein Tod, kein Hierophant, keine Gerechtigkeit/Liebe/Hohepriesterin, kein Hofkarten-Segen. `RULESET_VERSION` steht dafür auf `0.6.0`.

### Wertungsmathematik

Alle Konstanten liegen in `CONFIG.scoring` und werden von Partie, Rechner und Tests gemeinsam genutzt:

| Fall | Punkte |
| --- | --- |
| Vision exakt, > 0 | `+20 + 10 · Stiche` |
| Vision 0, keine Stiche | `+50` |
| Vision 0, Stiche gewonnen | `−50` |
| Abweichung, Überbieten | `−10 · gerundete Abweichung` |
| Abweichung, Unterbieten im Standard | `−15 · gerundete Abweichung` |
| Abweichung im Turbo | immer `−10` je Schritt |
| Abweichung im RAW – Die Nackte Zahl | immer `−10` je Schritt |
| Orakel Stern, exakte Nicht-Null-Vision | `+30` zusätzlich |
| Hofkarten-Segen (Standard) | `+courtKarma` je gewonnener Hofkarte (Bube 1 … König 4) |

**Halbe Stiche.** Der Tod kann einem Stich 0,5 Stiche geben. Ein Treffer liegt nur bei exakter Gleichheit vor. Abweichungen werden auf ganze Stiche **gerundet** (0,5 → 1, 1,5 → 2), damit alle Karmawerte ganzzahlig bleiben. Beispiele: Vision 1 / 1,5 Stiche → −10 (Überbieten); Vision 1 / 0,5 → −15 (Unterbieten, Standard).

### Stochastik

`chanceOfAtLeastOneTrump(n, deck, trumps) = 1 − Π (deck−trumps−i)/(deck−i)` für `i < n` – exakt hypergeometrisch, auf Hundertstelprozent gerundet. Bei 78 Karten und 22 Trümpfen: 1 Karte 28,21 %, 5 Karten 81,91 %, ab 57 Karten 100 %. Das Diagramm zeigt zusätzlich `P(≥ 2 Trümpfe)` über `1 − P(X ≤ 1)` und passt die Werte an die Rundengrößen des aktiven Modus an. RAW nutzt dasselbe 78-Karten-Deck, daher gelten dort dieselben Wahrscheinlichkeiten für die Rundengrößen 3–7.

## 5 · Spielablauf (`js/engine.js`)

Zustandsmaschine: `bidding → playing → roundOver → (bidding | gameOver)`.

- `initGame(n)` setzt Spielende, Rundenzähler, leert Timer und Chronik.
- `startRound()` mischt, teilt, zieht das Orakel und öffnet das Bieten.
- `submitHumanBid(b)` übernimmt die Vision, lässt Bots schätzen (`estimateBotBid`) und startet die Stiche.
- `playCard(playerIdx, cardIdx)` prüft Phase, Reihenfolge und Zulässigkeit, hebt den Teufelszwang auf, legt die Karte in den Stich und startet ggf. die Auswertung.
- `evaluateTrick()` ruft `ArcanumRules.resolveTrick` auf, verkündet das Ergebnis, wendet Effekte an und setzt die Eröffnung.
- `evaluateRoundScores()` wertet über `ArcanumRules.scoreRound`, aktualisiert `roundSummary` und startet die nächste Runde oder das Podium.

Alle Timer laufen über `schedule()` und werden bei Neustart oder Moduswechsel über `clearTimers()` verworfen. Effekte wirken ausschließlich hier – die UI entscheidet nie über Gültigkeit oder Wertung.

**Bot-Heuristik:** `Trümpfe + gerundet(Hofkarten · 0,34) + gerundet(hohe Farbkarten · 0,25)`, begrenzt auf die Rundengröße. Bots spielen die höchste zulässige **Nicht-Trumpf-Karte**, wenn möglich, sonst den höchsten zulässigen Trumpf. Im RAW-Modus schätzt die Heuristik `hohe Trümpfe (≥ XI) + gerundet(niedrige Trümpfe · 0,5) + gerundet(Asse/Könige · 0,3)`; das Zugverhalten ist dasselbe wie im Turbo.

## 6 · HUD und Darstellung

Das HUD besteht aus vier Blöcken und liest ausschließlich Zustand, den die Engine ohnehin hält:

1. **Kachelband** – Runde mit Fortschrittsbalken, Weltgesetz (Orakel), Regelwerk.
2. **Phasenband** – aktueller Zugstatus mit Farbcodierung je Phase.
3. **Karmakarte** – Karmawert in `clamp(52px, 6,4vw, 86px)` mit Tabellenziffern, Kennzahlen Vision/Stiche/Hand, Zielhinweis.
4. **Seitenleiste** – Gegnerliste mit Porträt, Karma und Stichbilanz, dazu dieselben Figuren kompakt in den Bot-Chips.

`renderHud()` schreibt in feste IDs, `renderUI()` erzeugt Hand- und Stichkarten über `cardMarkup()`. Porträts kommen als SVG-String aus `ArcanumAvatars.portrait()`; die Engine hält nur die Avatar-ID am Spieler (`player.avatar`), nie das Bild. Kartenmarkup und SVG-Kunst sind getrennt: `ArcanumCardArt` liefert das Motiv, das Markup nur Rahmen, Besitzerlabel und Tooltip.

## 7 · Animationsschicht

`ArcanumFx` ist eine kleine, DOM-freundliche Werkzeugkiste ohne Bibliothek:

| Baustein | Wirkung |
| --- | --- |
| `springStep` | gedämpfte Feder (Halbschrittintegration, stabil auch bei < 30 fps) |
| `flightPoint` | quadratische Bézierkurve für den Kartenflug |
| `fanTransform` | Fächerwinkel und Hub je Handkarte |
| `cardFlight` | Geisterkarte fliegt vom Handfach zum Stich |
| `clash` | Shake plus Trefferlabel beim Stichentscheid |
| `scoreCounter` | zählender Karmawert mit Auf-/Ab-Farbcodierung |
| `confetti` | Partikelregen für das Podium |

Alle Animationen prüfen `prefers-reduced-motion` und springen dann sofort ans Ziel. Bewegungen laufen über `transform`/`opacity`, damit sie auf dem Compositor bleiben.

## 8 · Spielstand und Persistenz

`GameEngine.serialize()` liefert ein versioniertes, DOM-freies Objekt:

```js
{ schema: STATE_SCHEMA_VERSION, ruleset: RULESET_VERSION, mode, numPlayers,
  round, maxRounds, phase, activePlayerIdx, leadSuit, oracle,
  trick: [{ playerIdx, uid, hidden }] }
```

Es gibt weiterhin **kein** `localStorage` und keine serverseitige Speicherung: Ein Neuladen verwirft die Partie. Das Schema ist die Grundlage für spätere Persistenz und Netzwerksnapshots; `schema` muss dafür bei Formatänderungen erhöht und migriert werden.

## 9 · Weltmanifest, Orte und Figuren

Die Bühne ist in drei Schichten getrennt: **Daten** (`worlds.js`), **Figuren** (`avatars.js`) und **Renderpipeline** (`scene3d.js`). Keine dieser Schichten entscheidet über Spielregeln.

### 9.1 · Manifest (`js/worlds.js`)

`ArcanumWorlds` ist eingefroren und die einzige Quelle für alle sichtbaren Namen und Farben. Jeder Eintrag der zehn Orte hat zwei Paletten:

- `scene` – **numerische** WebGL-Farben (`background`, `fog`, `stone`, `trim`, `accent`, `glass`, `floor`, `wood`, `seat`, `keyLight`, `fillLight`, `tableShape`) plus Materialfamilie (`floorPattern`) und Partikelart (`particles`).
- `ui` – **CSS-Hex** für HTML und SVG (`accent`, `glow`, `deep`).

Zusätzlich: `label`, `tagline`, `mood`, `description`, `world` (Verweis auf eine der drei Welten) und `camera` (empfohlener Abstand, Höhe, Blickziel). Drei Welten liefern Himmel, Horizont, Sternendichte, Nebelfarbe und Kamerapfad; jeder Ort gehört genau einer Welt, jede Welt ist bespielt (per Test geprüft).

`avatarForPlayer(index, isBot)` verteilt die zwölf Identitäten: Der Mensch erhält immer den **Adepten** (Krone), Bots bekommen paarweise verschiedene Gesichter, außerhalb des Sitzbereichs wird zyklisch weitergezählt. `roomPalette(id)` liefert die numerische Palette, `roomOptions()` die Auswahlliste.

### 9.2 · Hinweiskarte

`HOVER_HINTS` ist ein Wörterbuch aus Titel, Kurzbeschreibung (`short`) und Funktion (`action`) für jedes bedienbare Element – Kacheln, Phasenband, Gebot, Stich, Hand, Gegner, Podium, Kamera, Welten, Kodex, Diagramm, Rechner, Navigation. Zwei Ableitungen ergänzen es dynamisch:

- `roomHint(id)` – Kurzbeschreibung und Wirkung eines Ortes aus dem Manifest (die Orte stehen nicht im Wörterbuch, weil sie Daten sind).
- `cardHint(card, effect)` – Kurzbeschreibung aus dem Effekttext und die konkrete Funktion im Stich; ohne Effekt entscheidet `court` über den Hofkarten-Segen, sonst über den Rangwert.

`js/app.js` liest beim Überfahren oder Fokussieren `data-hint` (bzw. `data-hint="room"` plus `data-room`), füllt `#arc-hint-card` und verknüpft sie per `aria-describedby`. Fehlt ein Schlüssel, zeigt `hoverHint` einen neutralen Text – die Oberfläche steht nie ohne Beschriftung da.

### 9.3 · Figuren (`js/avatars.js`)

`ArcanumAvatars.portrait(avatar, { suffix })` zeichnet ein 120 × 120-Porträt als geschichtetes SVG. Die Geometrie ist fest, nur Farben und Frisuren wechseln:

| Baustein | Koordinaten / Umfang |
| --- | --- |
| Kopf | Mitte (60, 62), Breite 38–40 (x 40–80, y 38–78) |
| Hals und Schultern | y 78–87 bzw. 82–120 |
| Augen | y 63,4 (x 52,2 und 67,8), Brauen y 55,4 |
| Mund | y 73,4 |
| Sigill-Anhänger | `translate(85 85)`, Radius 12,6 |
| Beschnitt | Kreis mit Radius 58 |

Sechs Frisuren (`short`, `long`, `waves`, `braid`, `bun`, `curls`), zwei Draperien (`hood` als Rahmung mit Brauennaht, `veil` als Stirnband mit Gemme), sechs Kopfbedeckungen (`none`, `circlet`, `crown`, `helm`, `laurel`, `horns`), 13 Sigille. **Kapuze und Schleier rahmen nur** – sie füllen nie das Gesicht, sonst wirkt das Porträt in HUD-Größe wie eine Maske.

`paletteOf(avatar)` normalisiert jede Farbe zu CSS-Hex: Es liest ausschließlich `ui.*`, akzeptiert aber auch numerische WebGL-Werte (`0x123456` → `#123456`) und füllt fehlende Töne über `mix()`/`shade()` auf (Hautschatten, Robentiefe, Iris, Glanz). Ohne diese Schicht landeten WebGL-Zahlen als Hex-Fragmente im SVG – der Fehler, der die erste Porträt-Generation unbrauchbar machte.

`sigilGroup(name, { x, y, size, color })` liefert ein `<g>` zum Einbetten; `sigil(name)` ein eigenständiges SVG. **Niemals** ein komplettes `<svg>` in ein anderes SVG einbetten – librsvg (und damit `sharp`) lehnt doppelte `width`/`height`-Attribute ab.

IDs im SVG tragen den übergebenen `suffix` (`clip-av-<id>-<suffix>`), damit mehrere Porträts derselben Figur auf einer Seite kollisionsfrei bleiben.

### 9.4 · Renderpipeline (`js/scene3d.js`)

```
Manifest hydrieren (ROOMS → environments, WORLDS → worlds)
        │
        ▼
Bühne aufbauen:  buildWorld(world)      Himmel, Horizonte, Sternenfeld
                 buildAtmosphere(room)  Nebel, Licht, Partikel
                 buildEnvironment(id)   genau ein Raumbauer
                 spawnRitualTable()     Tisch, Sitzkreis, Kartenfächer
                 spawnHumanoidAvatars() sechs Figuren, Krone beim Menschen
        │
        ▼
Frame:  Controls → Kamera → Lichtflackern → Partikel → Renderer
        │
        ▼
Wechsel: clearEnvironment() gibt Geometrie, Material und Textur frei,
         danach Aufbau des neuen Ortes (kein Neuladen der Seite)
```

| Kennung | Baubauer | Kompositorischer Schwerpunkt |
| --- | --- | --- |
| `temple` | `buildSanctum()` | Marmor-Apsis, Säulenarkaden, Treppen, Sternrosette |
| `druid` | `buildGrove()` | Baumchronik, verästelte Stämme, Wurzelkreis, Runensteine |
| `mountain` | `buildPeak()` | offener Gipfel, Armillarsphäre, Fernrohr, Cairns |
| `library` | `buildLibrary()` | Bücherwände, Galerien, Leitern, Spitzbögen |
| `undersea` | `buildUndersea()` | Korallenpfeiler, Glasfenster, Kelp, Lichtstrahlen |
| `desert` | `buildDesert()` | Hufeisenarkaden, Gitter, Sonnenrosette, Palmen, Becken |
| `moon` | `buildMoon()` | Mondtor, Torii, Kiesgarten, Laternen, Spiegelfläche |
| `forge` | `buildForge()` | Glutofen, Basaltrippen, Ketten, Ambosse, Lavaadern |
| `ice` | `buildIce()` | Eisnave, prismatische Stützen, Spitzbögen, Nordlicht |
| `sky` | `buildSky()` | schwebendes Felsbett, Seiteninseln, Brücken, Pergola, Wolken |

Technische Leitplanken:

- **Three.js r128** (lokal unter `vendor/three/three.min.js`). r128 kennt kein `CapsuleGeometry` und kein `OrbitControls` im Global-Build – Figuren entstehen deshalb aus Kugel, Zylinder, Kegel, Box, Oktaeder und Dodekaeder, die Kamera aus eigenen Pointer-Handlern (Ziehen, Scrollen, Doppelklick) mit `resetCamera()`.
- **Texturen zur Laufzeit**: `marble`, `moss`, `sand`, `ice`, `water` werden als Canvas-Muster erzeugt; kein Bild wird nachgeladen.
- **Pixeldichte** ist auf 1,75 begrenzt (1,25 auf schwachen Geräten); `trackPerformance()` senkt sie bei anhaltend langsamen Frames weiter.
- **Seitenverhältnis**: `cameraDistanceForAspect(aspect)` hält den Abstand zwischen 19 und 58 Einheiten, `handLayout(width, count)` berechnet Kartenbreite, Überlappung und Gesamtbreite der Hand – beides ohne WebGL testbar.
- **`prefers-reduced-motion`** hält Partikel und Schwankungen an.
- **Ressourcen**: `disposeObject()` gibt Geometrien, Materialien und Texturen rekursiv frei; Ortswechsel leckt nicht.

Figuren bestehen aus Kopf, Hals, Schultern, Robe, Kapuze, Kopfbedeckung und Sigill-Anhänger (`buildHeadwear()` je Typ). `setActivePlayer(index)` hebt die aktive Figur über Emissive-Wert und Ring hervor, ohne die Geometrie neu zu bauen.

## 10 · Responsives Verhalten und Barrierefreiheit

Fluide Abstände, Typografie und Bühnenhöhe (`clamp()`), ein Klappmenü ab 900 px und umfließende Steuerleisten. Breakpoints: 1180 px (HUD zweispaltig), 900 px (Mobile-Navigation), 700 px (kompaktes HUD, einspaltige Steuerung), 430 px (HUD einspaltig), plus Querformat-Sonderfälle. Alle interaktiven Ziele sind mindestens 44 px groß, Zahlen verwenden Tabellenziffern, Fokus ist sichtbar (`:focus-visible` mit doppeltem Ring), Dialoge fangen den Fokus ein und schließen mit `Escape`, die Hinweiskarte erscheint bei Fokus genauso wie bei Mausberührung und ist über `aria-describedby` mit ihrem Auslöser verbunden, Statusänderungen laufen über `aria-live`-Regionen, und `prefers-reduced-motion` schaltet alle Animationen ab.

## 11 · Grenzen der Beta und Weg zum MMO

Die aktuelle Version ist **kein MMO-Client**: Spielregeln laufen im Browser, Bot-Timer und UI sind klientenseitig, es gibt keine Accounts, Transportebene, Serverautorität oder Persistenz.

Der Regelkern ist dafür bereits vorbereitet: `js/rules.js` ist frei von DOM und Rendering, alle Zufallsquellen akzeptieren einen Seed, und Spielstände sind versioniert. Für Netzwerkbetrieb sollte eine serverautoritäre Zustandsmaschine validierte, versionierte Spielerbefehle annehmen und unveränderliche Ereignisse (`CardPlayed`, `TrickResolved`, `RoundScored`) publizieren; Clients rendern diese Ereignisse und entscheiden nichts. Dazu gehören serverseitige Seeds, Reconnect-Snapshots, Schema-Migrationen, Missbrauchsschutz und Tests mit reproduzierbaren Partien. Keine dieser Netzwerkfunktionen ist in der Beta implementiert.

Neue UI- und Renderfunktionen sollen die Regeln nicht duplizieren: Regeln ändern sich ausschließlich in `js/rules.js`, Karten ausschließlich in `js/cards.js`.

## 12 · Wartbarkeit und Tests

`node --test tests/*.test.cjs` prüft unter anderem:

- 78 eindeutige Karten, 22 Große Arkana, 16 Hofkarten, Ass = 14,5, Effektregister vollständig.
- Alle 78 SVG-Motive einmalig, gültig und frei von Emoji/`NaN`; 22 unterschiedliche Arkana-Motive; Punktbilder zählen korrekt.
- Kodex-Reihenfolge (Große Arkana vor Farben) und alle Filter.
- Jede Regel und jeden Sonderfall: Narr/Welt, Magier, Kraft, Turm, Tod, Hierophant, Gerechtigkeit, Mond, Herrscherin, Rad, Liebende, Hofkarten-Segen.
- Wertung inklusive halber Stiche, Stern und Hofkarten – zusätzlich gegen den Engine-Pfad.
- Determinismus (gleicher Seed, gleiche Partie) und eine komplette Runde, die regelkonform terminiert.
- RAW – Die Nackte Zahl: 78-Karten-Volldeck (Große und Kleine Arkana), Rundengrößen 3–7, Trumpf-über-Farbe-Hierarchie (Große Arkana schlägt jede Kleine Arkana, 0–XXI unter Trümpfen, angespielte Farbe unter Farbkarten) ohne Kartenfunktionen (Narr/Welt, Turm, Tod, Kraft, Magier, Hierophant, Hofkarten-Segen), Bedienpflicht mit jederzeit erlaubten Trümpfen, Turbo-hafte Wertung und eine komplette RAW-Runde in der Engine ohne Orakel.
- Hypergeometrische Wahrscheinlichkeit und Monotonie.
- Animationsmathematik (Federkonvergenz, Bézier-Endpunkte, Fächersymmetrie).
- Manifest der zehn Orte und drei Welten: Farbtypen, Beschreibungen, Kameraabstände, Weltzuordnung.
- Alle zwölf Avatar-Porträts: gültiges SVG, eindeutige IDs je Suffix, einmalige Motive, aufgelöste Palette ohne `undefined`.
- Hinweiskarte: jeder Schlüssel hat Titel, Kurzbeschreibung und Funktion; jedes `data-hint` im HTML existiert im Wörterbuch.
- 3D-Manifeste ohne WebGL (`Scene.environments`, `Scene.worlds`), Kameraabstand über sechs Seitenverhältnisse, Kartenhand-Layout in fünf Breiten.
- Konsistenz von HTML-IDs, Skriptreihenfolge, CSS-Breakpoints und Versionsangaben.


## Multiplayer-Core-Integration (0.6.0-beta.3)

Der neue DOM-freie Kern in `js/core/game-state.js`, `game-commands.js` und `game-reducer.js` modelliert Spielzustand, Commands und deterministische Übergänge. Ein Browser-Adapter (`js/core/legacy-adapter.js`) überführt Zustand in die bisherige `GameEngine`-Schnittstelle und übernimmt UI, Timer und Bot-Heuristik. Die Regeln bleiben ausschließlich in `js/rules.js`. Neu sind die explizite Hohepriesterin-Wahl und Empfänger-spezifische Snapshots. Die Netzwerkebene ist noch nicht vorhanden.

Siehe [ADR 0001](adr/0001-multiplayer-architecture.md) und [ADR 0002](adr/0002-multiplayer-core-migration.md). `GameEngine.serialize()` projiziert nach Adapterinstallation den sichtbaren Zustand des lokalen Spielers und darf nicht als vollständiger Reconnect-Snapshot interpretiert werden. Die alte Beschreibung unter §8 dokumentiert den Stand vor dem Adapter.


## Private WebRTC-Lobby (0.7.0-beta.1)

Die Online-Anwendung nutzt `js/net/webrtc.js` (RTCPeerConnection + geordneter DataChannel, manuelle SDP-/ICE-Codes), `js/net/private-room.js` (Host-Sitzung mit 2–6 Sitzen, Ready, Command-/Snapshot-Synchronisation) und `js/net/online-ui.js` (eigener Kartentisch). Sie ist **neben** der Offline-Bot-Engine aufgebaut, ohne deren Spielzustand zu verändern. WebRTC-Verbindungen sind nur für private, ungewertete Partien vorgesehen. Host ist führend und validiert jeden Guest-Command über den bestehenden `ArcanumGameReducer`; die Rollenbindung stammt aus dem jeweiligen DataChannel, nicht aus einem vom Gast übermittelten `actorId`. Der Host sendet ausschließlich `snapshotFor(state, recipientId)` und niemals den vollständigen Zustand samt RNG/Deck. Public-State umfasst auch Zugverbote und Rundenbilanz, damit Gäste gültige Karten markieren können.

**Verbindungsaufbau:** Host generiert je Gast ein vollständiges Offer (inklusive ICE-Kandidaten) → Gast importiert Offer und erzeugt Answer → Host importiert Answer → DataChannel öffnet → HELLO/Versionstest → WELCOME → ROSTER/READY → Host startet bei vollständig besetzter Lobby. Keine öffentliche Server-Registrierung. ICE benötigt für manche Netze STUN und/oder TURN; das MVP verwendet optional einen öffentlichen STUN-Dienst, keinen TURN-Relay. Abbruch des Host-/Peer-Kanals beendet die laufende Partie (kein Reconnect), ungewertetes Spiel ist nicht betrugssicher.

**Teststand:** `tests/private-room.test.cjs` und `tests/p2p-browser-smoke.cjs` ergänzen die bestehende Node-/Chromium-CI. Siehe README für den manuellen Signaling-Ablauf. Weitere Schritte sind Reconnect, Host-Failover und erst später serverautoritative Ranked-Partien.


## 0.7.1-beta.1: Vier Bereiche, Standard-Stichkorrektur und ICE-Diagnose

Die Anwendung besitzt vier zugängliche Panels unter `js/workspace-tabs.js`: **Lokal/Bots**, **Multiplayer**, **Kodex & Stochastik** (inkl. Regelwerk) und **Wertung**. Die bestehende `online-lobby` wird nach DOM-Initialisierung in das Multiplayer-Panel verschoben; der Offline-GameEngine-Zustand bleibt getrennt. Tab-Steuerung unterstützt Pfeiltasten, Home/End, Hash-Deep-Links und Mobile-Navigation. `js/mode-hints.js` erzeugt kontextbezogene Hovertexte; das Regelwerk bestimmt, ob Spezialeffekte gelten.

**Regelkorrektur 0.6.1:** `ArcanumRules.resolveTrick` wertet beim Hierophanten den regulären Kartensieger weiterhin aus. Oracle-Rangwirkungen bleiben aktiv; nur Stich-Karteneffekte werden ausgeschaltet. `GameEngine` und `ArcanumGameReducer` schreiben auch dann den gewonnenen Stich gut. Das letzte öffentliche Stich-Snapshot enthält Sieger, gewonnene Stiche und die Rangwerte aller gespielten Karten.

**ICE-Diagnostik:** `js/net/webrtc.js` zählt host/srflx/relay/prflx ICE-Kandidaten, meldet Gathering- und Connection-Zustände und unterstützt benutzerkonfigurierten STUN sowie optional TURN mit eigenen Zugangsdaten. Diese Daten werden nicht im SDP-Signaling übertragen oder gespeichert. TURN verursacht nur Kosten, wenn jemand einen Relay-Dienst betreibt/benutzt; es bleibt freiwillig und ist nicht im Projekt enthalten.


## 0.7.2-beta.1 – Bewertungsdarstellung und öffentliches Match-Protokoll

`ArcanumRules.createRanker()` liefert interne relative Vergleichswerte (unter anderem −500 + Farbwert, 200 + Trumpfnummer, Kraft-Sonderwert 5000). **Diese Zahlen sind kein Bestandteil des kanonischen Kartengrundwerts.** `ArcanumRules.describeTrickCard(card, context)` stellt die Bedeutung nach Modus, Anspielfarbe, Weltgesetz und Hierophant für die Anzeige dar; die eigentliche Vergleichslogik bleibt in `resolveTrick`. `lastTrick.leadSuit` wird als öffentliches Metadatum übertragen.

**Regel-Fix 0.6.2:** Das Liebende-Orakel bleibt bei Hierophant-Stichen wirksam. `resolveTrick` liefert weiterhin `loversPartner`; der Core schreibt den Partner-Stich auch bei `cancelled = true` gut. Karten-Sondereffekte bleiben annulliert. Der Legacy-Botpfad verwendet denselben reinen Regelkern. Für das Liebende-Orakel werden Hofkarten-Karma (`courtKarma`) und Partner-Hofkarten-Karma (`partnerCourtKarma`) getrennt ermittelt und dem jeweils eigenen Konto gutgeschrieben. Öffentliche TrickResolved-Events nennen anschließend Gewinner, Karma und Wirkungen, jedoch keine geheimen Handkarten.

**Öffentliche Chronik:** `ArcanumGameReducer.publicEvents()` entfernt bei `CardPlayed.hidden` die verdeckte UID. Der Host speichert höchstens 180 freigegebene Events im Arbeitsspeicher und überträgt an Gäste ausschließlich neue `events` zusammen mit dem per Empfänger projizierten `view`; die Sequenz muss übereinstimmen. Die Gäste bauen daraus ihr lokales Protokoll auf. Der Formatierer `js/net/match-presentation.js` erzeugt sichere textuelle Ereigniszeilen. **Keine geheime Hand, kein Seed, keine vorherige Mondidentität und keine dauerhafte Speicherung.**

**HUD:** `js/net/online-ui.js` rendert aus `view.players` pro Sitz ein eigenes Karten- und Karma-Summary sowie eine inkrementell ergänzte Chronik. Scores kommen unverändert aus den bestehenden Reducer-States. Keine unabhängige Berechnung im Browser-HUD.

## 0.7.2-beta.2 – Standard-Multiplayer-QA

Die Node-Suite prüft deterministische vollständige Partien und feste Effekt-Fixtures über Reducer und empfängerbezogene Snapshots. Die separate Chromium-Matrix nutzt echte lokale WebRTC-DataChannels, je Sitz einen Browserkontext und UI-Aktionen, inklusive Gast-Reload und kontrolliert verzögerter/verlorener Anwendungsnachrichten. Produktionscode erhält keine Test-Backdoor. Artefakte enthalten nur öffentliche HUD-/Chronik-Informationen. [QA-Spezifikation](MULTIPLAYER-QA.md); physische Abnahme separat #24, keine Stable-Freigabe.

## 0.8.0-beta.1 – Release-gebundene Offline-PWA

Der Service Worker (`sw.js`) importiert `precache-manifest.js`, dessen vollständige Asset-Liste und Git-Blob-Hashes durch `scripts/generate-precache.cjs` erzeugt und in CI abgeglichen werden. Install prüft alle Byte-Inhalte, aktiviert nur einen vollständigen Cache und ersetzt niemals einen laufenden Client erzwungen. Cache-first ausschließlich für die App-Shell und erlaubte statische Dateien, keine dynamischen Daten. `js/pwa.js` registriert den Worker und meldet Offline-/Update-Status. Scope und Start-URL sind relativ zum Deployment-Pfad. Regeln, Reducer und Rejoin bleiben unverändert. Siehe [PWA.md](PWA.md).
