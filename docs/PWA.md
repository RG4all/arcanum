# ARCANUM PWA — Offline- und Release-Betrieb

Version 0.8.0-beta.1. Installierbare statische Anwendung (HTTPS oder localhost),
ohne eigenen Backend-Server. Start-URL und Scope sind relativ und funktionieren
auch unter einem GitHub-Pages-Projektpfad. Chromium kann die Installation anbieten;
Android und iOS benötigen je nach Browser das Menü „Zum Startbildschirm“. Die
tatsächliche Installation auf physischen Geräten ist noch nicht abgenommen.

## Verwendung

Online öffnen, bis „Offline-Cache bereit“ erscheint, einmal neu laden. Dann ohne
Netz die Anwendung öffnen und eine Bot-Partie spielen. 78 Karten werden im Client
als SVG erzeugt; CSS, Renderer, Regeln, Avatare und lokale Vendor-Skripte sind
enthalten. Externe Webfonts werden nicht durch den Worker gecacht; CSS-Fallback
funktioniert offline. WebRTC kann ohne erreichbare Gegenstelle nicht spielen.

## Release-Cache und Migration

- Manifest aus der Paketversion und allen expliziten statischen App-Dateien.
- Git-Blob-SHA-1 prüft die exakten ausgelieferten Bytes (Release-Konsistenz,
  keine Signatur oder zusätzliche kryptografische Vertrauensgarantie).
- Cache-Name enthält Deployment-Scope, Version und Manifest-ID. Installation
  prüft zunächst jeden Download im Arbeitsspeicher; erst danach wird der neue
  Cache geschrieben. Ein fehlendes/falsches Asset erzeugt keinen persistenten
  Teilcache.
- Der Browser aktiviert einen neuen Worker erst, wenn alte kontrollierte Clients
  geschlossen sind. Kein skipWaiting/clients.claim, keine automatische Unterbrechung.
- Aktivierung prüft Vollständigkeit und löscht nur alte ARCANUM-Caches desselben
  Scopes. Ein fehlender Cache-Eintrag liefert 503 statt unpassende Netzwerkdateien.
- Keine automatische Migration einer laufenden Partie; bestehende Spielstand-
  und Regelwerksvalidierung bleibt maßgeblich. Regelwerk 0.6.2 unverändert.
  Ein künftiger Regelwerkswechsel wird als vollständiges Release installiert.
- Nach Änderung eines statischen Assets: Paket/HTML/README/Changelog versionieren,
  npm run pwa:manifest, npm test, CI; alle Dateien atomar deployen.
  Selbst bei nicht-atomarem Hosting verhindert der Byte-Abgleich einen Mischcache.
- Fehler: erneut online öffnen, Browser-Update prüfen. Bei beschädigtem Cache
  ARCANUM-Website-Daten löschen und online neu installieren (verliert lokale
  Einstellungen und Rejoin-Sitzung; niemals während einer laufenden Partie).

## Datenschutz und Grenzen

Nur exakte, gleichursprüngliche GET-URLs der Allowlist ohne Query werden bedient.
Kein Runtime-Caching, keine SDP-Codes, TURN-Zugangsdaten, Rejoin-Tokens, WebRTC-
Nachrichten oder persönlichen Spielstände. SessionStorage bleibt getrennt.
Andere Origins und nicht erlaubte URLs werden nicht abgefangen. Ein Service Worker
garantiert weder dauerhafte Speicherverfügbarkeit noch Schutz gegen XSS.

## Tests

Node prüft Manifest/Version/Allowlist/Byte-Hashes. Chromium testet Erstinstallation,
Offline-Neuladen/Bot-Züge, kontrollierte Cache-Inhalte, Update mit absichtlich
falschem Asset, Erhalt des alten Release und vollständige neue Aktivierung nach
Schließen alter Tabs. Native Installation auf physischen Desktop-/Android-/iOS-
Geräten und reale Netzwerkprüfung werden in Issue #24 dokumentiert; #19 bleibt bis zur Installationsabnahme offen.

Der Chromium-Smoke nutzt die vollständige Chromium-Engine im neuen Headless-Modus
und normale Browser-Navigation nach der ersten Aktivierung. Ein aktiver Worker
allein genügt nicht: Navigation muss durch den Worker bedient werden, der Tab
muss einen Controller besitzen und eine Offline-Partie muss erfolgreich sein.
