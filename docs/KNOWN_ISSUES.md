# Bekannte Probleme und offene Punkte

> Stand M1 (13.12.2026). Sortiert nach Schwere. Erledigte Punkte werden mit Datum entfernt und im CHANGELOG erwähnt.

## Vor einem öffentlichen Betrieb zu lösen

1. **Nicht auf Hetzner getestet.** PHP-/MariaDB-Version, `memory_limit`, gleichzeitige PHP-Prozesse, `.htaccess`-Verhalten und DocumentRoot-Einstellung sind auf dem echten Tarif zu prüfen (`php backend/bin/arcantis doctor`).
2. **Keine Tests auf echten Geräten.** Alle Mobile-Prüfungen sind Browser-Emulationen (Playwright) bzw. Screenshots. iOS Safari (Safe Areas, Audio-Freischaltung, PWA-Standalone) und Android Chrome sind ungeprüft.
3. **2FA nur für den Betreiber.** Der Login erzwingt TOTP für Accounts mit hinterlegtem Geheimnis. Es fehlen: Selbsteinrichtung (QR-Code), Wiederherstellungscodes, Pflicht-2FA für alle Accounts mit Teamrechten. Muss vor M7 (Teamwerkzeuge) stehen.
4. **Keine Passwort-zurücksetzen- und E-Mail-Bestätigungsfunktion** (kein Mailversand implementiert).
5. **Lizenz:** GPLv3 ist mit dem Apple App Store schwer vereinbar; Asset-Lizenz noch nicht festgelegt; Urheberrechtsstatus KI-generierter Bilder ungeklärt.
6. **Repository ist öffentlich.** Keine Geheimnisse committen; ein automatischer Secret-Scan (gitleaks) fehlt noch.
7. **Kein Release-Paket** (`npm run release` existiert noch nicht); Deployment derzeit nur manuell.

## Funktional

8. Gelöschte Charaktere werden nur deaktiviert (Soft Delete); eine Wiederherstellung durch das Team und eine endgültige Löschfrist (Datenschutz) sind nicht umgesetzt. Die Oberfläche sagt das ehrlich.
9. Registrierungslimit 5 pro Stunde und IP kann Spieler hinter geteilten IPs (Schulen, Mobilfunk-NAT) treffen. Behelf: `php backend/bin/arcantis ratelimit:clear`. Ein feineres Verfahren ist offen.
10. Service Worker nur im Produktionsbuild aktiv und dort ungetestet.
11. Der Browser meldet beim Start ohne Sitzung einen 401 von `/api/v1/auth/me` in der Konsole. Das ist erwartetes Verhalten, sieht aber nach einem Fehler aus.

## Grafik und UX

12. Die SVG-Paperdoll ist einfach und kindlich proportioniert, nur Frontalansicht, ohne Laufanimation. Ein hochwertigerer Figurenstil mit 8 Richtungen ist für M2 nötig.
13. Nur fünf KI-Bilder (Testbatch). Weltgrafiken, Karten, Porträts der Lehrer fehlen.
14. Der Schulquiz-Dialog scrollt auf 844×390, weil nicht alle Antworten auf einmal passen.
15. Kein Kontrast-Audit mit Werkzeug durchgeführt; Farben wurden nur visuell geprüft.
