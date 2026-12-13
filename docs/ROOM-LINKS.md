# ARCANUM Raumlinks – Beta 0.7.3-beta.1

## Einmalige Einrichtung (Host/Betreiber)

1. Cloudflare-Konto auf Workers Free verwenden. Keine Paid-Option aktivieren.
2. Im Repository: cd signaling, dann npx wrangler login und npx wrangler deploy.
   Die mitgelieferte wrangler.toml definiert einen SQLite Durable Object und
   eine erlaubte Origin (https://rg4all.github.io). Bei anderer Auslieferung
   ALLOWED_ORIGINS entsprechend konfigurieren. Nur explizite HTTPS-Origins erlauben.
3. Wrangler gibt die HTTPS-URL aus. Diese als wss://... (ohne Pfad) in ARCANUM
   unter Multiplayer / Signaling-Adresse eintragen. Der Browser merkt sich
   ausschließlich diese Adresse; keine Zugangsdaten. Das Deployment ist nicht
   Teil der GitHub-Actions-CI und benötigt den eigenen Cloudflare-Account.

Lokale Entwicklung: im signaling-Verzeichnis npx wrangler dev starten,
ALLOWED_ORIGINS für http://127.0.0.1:8765 setzen. Im Host ws://127.0.0.1:8787
eintragen. Statische Website separat per HTTP-Server bereitstellen. Externe
Clients brauchen HTTPS/WSS; localhost ist nicht von einem Smartphone erreichbar.

## Spielen

Host: Name, Plätze, Regelwerk, Raumlink erstellen, Raumlink kopieren. Derselbe
Link gilt für alle Gäste. Gast: Link öffnen, Name eingeben, Raum beitreten,
Bereit. Host startet, sobald alle verbunden sind. Keine SDP-Texte mehr nötig.

Die Gastadresse zeigt den Signaling-Endpunkt vor der Verbindung an. Links nur
von vertrauenswürdigen Personen öffnen; ein Link ist eine private Einladung,
kein Login oder Ranglisten-Nachweis. Nicht öffentlich posten. Die Raumkennung
steht im URL-Fragment, nicht im HTTP-Query. Der Relay sieht sie im WebSocket-Pfad
und sieht die SDP-Metadaten (einschließlich ICE-Adressen). Kein SDP-Logging
aktivieren. Der Host vertraut dem Betreiber des Relays für die korrekte
Vermittlung; kein Schutz gegen einen böswilligen Relay behauptet.

## Architektur und Grenzen

- WebSocket-Relay nur für Offer/Answer. Der Host bleibt Spielautorität und
  WebRTC-DataChannels transportieren Spielzüge. Kein Spielzustand, keine Hände,
  Rejoin- oder TURN-Passwörter im Relay.
- Host erzeugt 256-Bit-Geheimnis; SHA-256 daraus ist der Raumbezeichner.
  Gast kennt nur Bezeichner und kann deshalb nicht die Host-Rolle übernehmen.
  Ein Host, höchstens fünf wartende Gäste, gerichtete Offer/Answer-Nachrichten,
  maximale Nachrichtengröße und feste Rollen. Zwei Stunden Raumlebensdauer.
  Abgelaufene oder fehlgeschlagene Offers geben unverbundene Sitze wieder frei.
- Gast schließt Signaling nach WebRTC-Verbindung; Host schließt bei Partiestart.
  Keine automatische Signaling-Wiederaufnahme bei Ausfall. Manuelle Codes
  bleiben verfügbar, ebenso der bisherige authentifizierte manuelle Rejoin.
  Automatischer Rejoin über Raumlink ist eine getrennte Ausbaustufe.
- STUN bleibt erforderlich für viele externe Netze, TURN optional; kein
  Signaling-Dienst garantiert NAT-Durchdringung. Bei WebRTC-Fehlern ICE-Diagnose
  und ggf. eigenen TURN nutzen.
- Der Cloudflare Free-Tarif hat Quoten; bei Erschöpfung können Einladungen
  ausfallen. Kein kostenpflichtiger Tarif, keine Abrechnungsgarantie außerhalb
  des Free-Plans. https://developers.cloudflare.com/durable-objects/platform/pricing/
- Kein MiroTalk-Code oder öffentlicher MiroTalk-Dienst wird eingebunden.
  Vor öffentlichem Betrieb Missbrauchsschutz, Datenschutz und reale Geräte
  prüfen. Origin-Filter und Raumkapazität ersetzen keine globalen Rate-Limits.

## Abnahme

Node prüft Einladungsformat, Rollen, Host-Authentisierung, gerichtete Nachrichten,
volle Räume, ungültige Signale und sechs Sitze. Chromium verwendet denselben
Relay-Code mit einem lokalen WebSocket-Server sowie echte WebRTC-Verbindungen
in unabhängigen Browserkontexten für 2/3/6 Teilnehmer. Die Tests starten eine
Standard-Partie; die vollständigen Standard-Runden bleiben in der vorhandenen
separaten QA-Matrix. Cloudflare-Deployment und physische Geräte/Cross-NAT sind
nicht durch lokale CI belegt. Issue #24 bleibt offen.

Parallel entwickelt: PR #22 (PWA). Bei Zusammenführung Versionsmetadaten und
Precache-Manifest neu erzeugen, damit die Raumlink-JS-Datei offline enthalten ist.
