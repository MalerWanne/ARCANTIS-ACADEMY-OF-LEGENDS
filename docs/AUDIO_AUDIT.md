# Audioprüfung der ForgeGUI-Klänge (M3-C Task 11, 26.12.2026)

**Nicht nach Gehör geprüft.** Alle Urteile in diesem Bericht sind rein technisch (Messwerte von ffprobe/ffmpeg).
Klangbild, Passung zur Schule, Störgeräusche, Artefakte der KI-Generierung und die Wirkung auf
Smartphone-Lautsprechern hat niemand angehört. Ein Hörtest durch einen Menschen steht aus.

## Quelle

Die 19 Generierungen aus `docs/ASSET_LICENSES.md` (Abschnitt „KI-generierter Klang (ForgeGUI)“, Probe und Serie
Abschnitt 1) wurden **ohne neue Generierung und ohne Credits** über den Abruf vorhandener Aufträge lokal gespeichert
(26 MP3-Dateien, der Messauftrag Inferno-Wirkklang liefert drei Varianten a/b/c). Die Quelldateien liegen nur lokal
und sind nicht im Repository; ihre Speicher-URLs stehen nirgends im Repository.

Zuordnung Datei → Job-ID: über die Tabellen in `ASSET_LICENSES.md` (Klang/Dauer). Eindeutig bis auf einen Punkt:
die Probe „Soundeffekt Frost Eissplitter“ (`5a73779b-…`) ist laut Name ein Klang für den Zauber Eissplitter, laut
Tabelle aber nicht als Wirk- oder Treffer-Klang bezeichnet. Sie ist als **Wirkklang von Eissplitter** eingebunden
(Annahme, nicht gehört; Eissplitter-Treffer nutzt die Frost-Treffer-Datei).

## Methode

Werkzeug: `tools/audio/audit.mjs` (Node 22 + ffprobe/ffmpeg 6.1.1 mit libopus, lokal ausgeführt).

| Messwert | Verfahren |
|---|---|
| Dauer, Abtastrate, Kanäle, Bitrate | ffprobe |
| Integrated Loudness (LUFS), Loudness Range (LRA) | EBU R128 über `loudnorm` (nur Messung, `print_format=json`) |
| True Peak (dBTP) | `loudnorm`-Messung (überabgetastet) |
| Stille Anfang/Ende | dekodiert (32-bit-Float), Zeit bis zum ersten bzw. nach dem letzten Abtastwert über −50 dBFS |
| Clipping | Anzahl Abtastwerte mit Betrag ≥ 0,999 |
| Schleifennaht (Musik) | Sprung letzter→erster Abtastwert und Pegeldifferenz (RMS) der ersten/letzten 50 ms |

Aufruf: `node tools/audio/audit.mjs <ordner> --md`

## Messwerte der Quelldateien (MP3, wie von ForgeGUI geliefert)

| Datei | Art | Dauer s | Hz | Kan. | kbit/s | LUFS | dBTP | LRA | Stille Anf./Ende s | Clip | Naht Sprung / ΔRMS dB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `astral-cast.mp3` | SFX | 1.484 | 44100 | 2 | 177 | -14.95 | -4.48 | 0 | 0.009 / 0.402 | 0 | – |
| `astral-hit.mp3` | SFX | 1.469 | 44100 | 2 | 171 | -23.66 | -3.91 | 0 | 0.009 / 0.53 | 0 | – |
| `celestial-cast.mp3` | SFX | 1.482 | 44100 | 2 | 190 | -15.3 | -4.31 | 0 | 0.011 / 0.111 | 0 | – |
| `celestial-hit.mp3` | SFX | 1.464 | 44100 | 2 | 188 | -19.76 | -7.61 | 0 | 0.01 / 0.382 | 0 | – |
| `chronos-cast.mp3` | SFX | 1.491 | 44100 | 2 | 169 | -10.5 | -1.37 | 0 | 0.026 / 0.032 | 0 | – |
| `chronos-hit.mp3` | SFX | 1.466 | 44100 | 2 | 145 | -8.68 | -0.01 | 0 | 0.006 / 0.012 | 0 | – |
| `frost-cast.mp3` | SFX | 1.46 | 44100 | 2 | 155 | -15.17 | -0.72 | 0 | 0.01 / 0.539 | 0 | – |
| `frost-hit.mp3` | SFX | 1.464 | 44100 | 2 | 183 | -15.64 | -0.79 | 0 | 0.008 / 0.39 | 0 | – |
| `inferno-cast-a.mp3` | SFX | 1.491 | 44100 | 2 | 150 | -16.52 | -1.93 | 0 | 0.008 / 0.463 | 0 | – |
| `inferno-cast-b.mp3` | SFX | 1.477 | 44100 | 2 | 150 | -14.94 | -1.51 | 0 | 0.014 / 0.258 | 0 | – |
| `inferno-cast-c.mp3` | SFX | 1.515 | 44100 | 2 | 128 | -20.19 | -5.97 | 0 | 0 / 0.406 | 0 | – |
| `inferno-hit.mp3` | SFX | 1.456 | 44100 | 2 | 134 | -13.99 | -1.43 | 0 | 0.012 / 0.399 | 0 | – |
| `music-battle.mp3` | Musik | 60.024 | 48000 | 2 | 192 | -12.98 | -0.74 | 8.5 | 0.023 / 0.957 | 0 | 0 / 68.01 |
| `music-boss-draft.mp3` | Musik | 60.024 | 48000 | 2 | 192 | -13.93 | -0.5 | 15.7 | 0.023 / 1.56 | 0 | 0 / 66.65 |
| `music-defeat.mp3` | Musik | 15.072 | 48000 | 2 | 192 | -24.13 | -7.38 | 20.2 | 0.023 / 0.59 | 0 | 0 / 61.6 |
| `music-tutorial.mp3` | Musik | 60.024 | 48000 | 2 | 192 | -20 | -3.69 | 7 | 0.034 / 0.346 | 0 | 0 / 36.35 |
| `music-victory.mp3` | Musik | 12.024 | 48000 | 2 | 192 | -12.53 | -0.28 | 17 | 0.491 / 0.65 | 0 | 0 / 51.13 |
| `nature-cast.mp3` | SFX | 1.462 | 44100 | 2 | 168 | -20.47 | -1.11 | 0 | 0.019 / 0.284 | 0 | – |
| `nature-hit.mp3` | SFX | 1.485 | 44100 | 2 | 117 | -25.56 | -1.32 | 0 | 0.01 / 0.97 | 0 | – |
| `probe-fire-cast.mp3` | SFX | 1.98 | 44100 | 2 | 149 | -11.65 | -1.19 | 0 | 0.01 / 0.306 | 0 | – |
| `probe-frost-eissplitter.mp3` | SFX | 1.964 | 44100 | 2 | 195 | -18.15 | -0.98 | 0 | 0.017 / 0.081 | 0 | – |
| `reaction-wildfire.mp3` | SFX | 2.568 | 44100 | 2 | 169 | -9.53 | -1.13 | 0 | 0.025 / 0.039 | 0 | – |
| `tempest-cast.mp3` | SFX | 1.486 | 44100 | 2 | 124 | -8.55 | 0.57 | 0 | 0.008 / 0.501 | 1 | – |
| `tempest-hit.mp3` | SFX | 1.481 | 44100 | 2 | 125 | -11.09 | -0.06 | 0 | 0.007 / 0.884 | 0 | – |
| `umbra-cast.mp3` | SFX | 1.436 | 44100 | 2 | 136 | -12.59 | -1.51 | 0 | 0.025 / 0.476 | 0 | – |
| `umbra-hit.mp3` | SFX | 1.461 | 44100 | 2 | 117 | -14.67 | -1.48 | 0 | 0.011 / 0.894 | 0 | – |

## Urteil je Datei (technisch)

| Datei | Urteil | Begründung (Messung) |
|---|---|---|
| `inferno-cast-a` | übernehmen (nachbearbeitet: Pegel) | gewählt aus drei Varianten, siehe unten |
| `inferno-cast-b` | nicht eingebunden | Variante; nicht gewählt |
| `inferno-cast-c` | nicht eingebunden | Variante; leiseste (−20,2 LUFS), bräuchte +4,2 dB |
| `probe-fire-cast` | nicht eingebunden | Probe; Inferno-Wirken ist mit Variante a besetzt |
| `inferno-hit`, `frost-cast`, `umbra-*`, `celestial-cast`, `astral-cast`, `chronos-*`, `reaction-wildfire` | übernehmen (nachbearbeitet: Pegel) | kein Clipping, Stille ≤ 26 ms am Anfang, nach linearer Pegelanpassung im Ziel |
| `tempest-cast` | nachbearbeiten (erledigt) | Quelle True Peak **+0,57 dBTP**, 1 geclippter Abtastwert; durch die Absenkung auf −16 LUFS (−7,4 dB) behoben |
| `tempest-hit`, `chronos-hit`, `frost-hit` | nachbearbeiten (erledigt) | True Peak ≥ −0,8 dBTP; durch Absenkung bzw. Limiter behoben |
| `astral-hit`, `celestial-hit`, `probe-frost-eissplitter` | nachbearbeiten (erledigt, Limiter) | leise (−18 bis −23,7 LUFS) mit kurzen Spitzen; Anhebung nur mit Limiter (−5 dBFS) möglich; `celestial-hit.m4a` bleibt 1,55 LU unter dem Ziel (Opus im Ziel) |
| `nature-cast`, `nature-hit` | **ersetzen oder von Hand nachbearbeiten** | sehr hoher Spitzenfaktor (Quelle −20,5 bzw. −25,6 LUFS bei −1,1/−1,3 dBTP); auch mit Limiter −9 dBFS nur −18,5 bzw. −21,4 LUFS; leiser als die übrigen Schulen |
| `music-battle`, `music-tutorial` | übernehmen (nachbearbeitet), Schleife **nachbearbeiten** | keine nahtlose Schleife: Anfang mit vollem Pegel, Ende blendet in ≈ 3 s aus (ΔRMS der Ränder 26–35 dB nach dem Zuschnitt); im Spiel per Überblendung 3 s geschleift |
| `music-boss-draft` | übernehmen als **Entwurf**, ersetzen | Probe „Boss-Thema (Entwurf)“; technisch in Ordnung, gleiche Schleifenlage wie oben |
| `music-victory` | übernehmen (nachbearbeitet) | 0,49 s Stille am Anfang → abgeschnitten |
| `music-defeat` | übernehmen (nachbearbeitet, Limiter) | Quelle −24,1 LUFS, LRA 20,2; Anhebung auf −18 LUFS mit Limiter −3 dBFS |

### Wahl der Inferno-Wirkvariante

Gewählt ist **Variante a** (gleicher Job `c301ffb4-…`): Sie liegt mit −16,5 LUFS (Quelle) am nächsten am Ziel
(−16 LUFS), braucht also die kleinste Pegeländerung (+0,5 dB), hat 1,9 dB Spitzenabstand, kein Clipping und 8 ms
Anfangsstille. Variante b (−14,9 LUFS, −1,5 dBTP) wäre ebenfalls brauchbar; Variante c ist mit −20,2 LUFS deutlich
leiser. Die Wahl ist rein technisch, nicht gehört. b und c sind nicht im Repository.

## Wandlung für das Web

Werkzeug: `tools/audio/convert.mjs` (Aufruf `node tools/audio/convert.mjs <quellordner> client/public/audio`).

1. Abtastrate 48 kHz, Stille unter −50 dBFS am Anfang (alle) und am Ende (nur Musik) abschneiden.
2. **Pass 1** misst Lautheit und True Peak (`loudnorm`), **Pass 2** wendet die gemessenen Werte **linear** an
   (`linear=true`). Ziel −16 LUFS (SFX) bzw. −18 LUFS (Musik), True Peak −1,5 dBTP (Reserve für den Kodierer).
3. Reicht der Spitzenabstand für eine lineare Anhebung nicht, begrenzt vorher `alimiter` bei 192 kHz
   (vierfach überabgetastet) auf −3 dBFS, bei Bedarf stufenweise bis −9 dBFS.
4. Kodierung: Opus in Ogg (SFX 64 kbit/s, Musik 80 kbit/s, VBR) und AAC in MP4 (SFX 128 kbit/s, Musik
   112 kbit/s, `faststart`); Metadaten entfernt. Überschreitet eine kodierte Datei −1 dBTP (Überschwinger des
   Kodierers), wird sie mit der kleinsten ausreichenden Absenkung neu kodiert (Bisektion, 0,1 dB).
5. Jede Ausgabe wird erneut gemessen (Tabelle unten). Toleranz: ±1 LU, True Peak ≤ −1 dBTP, kein Clipping.

Gemessene Absenkungen nach dem Kodieren: `probe-frost-eissplitter` 0,35/0,61 dB (ogg/m4a), `nature-cast`
1,61/0,75 dB, `nature-hit` 0,54/0,76 dB, `celestial-hit` m4a 0,66 dB, `astral-hit` m4a 0,6 dB.
Alle 23 Klänge sind linear normalisiert (kein dynamischer `loudnorm`-Modus).

## Messwerte der ausgelieferten Dateien (`client/public/audio/`)

| Datei | Art | Dauer s | Hz | Kan. | kbit/s | LUFS | dBTP | LRA | Stille Anf./Ende s | Clip | Naht Sprung / ΔRMS dB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `astral-cast.m4a` | SFX | 1.495 | 48000 | 2 | 126 | -16.25 | -5.41 | 0 | 0 / 0.426 | 0 | – |
| `astral-cast.ogg` | SFX | 1.501 | 48000 | 2 | 62 | -15.99 | -4.69 | 0 | 0 / 0.408 | 0 | – |
| `astral-hit.m4a` | SFX | 1.501 | 48000 | 2 | 127 | -16.76 | -1.35 | 0 | 0 / 0.391 | 0 | – |
| `astral-hit.ogg` | SFX | 1.507 | 48000 | 2 | 67 | -15.91 | -1.39 | 0 | 0 / 0.381 | 0 | – |
| `celestial-cast.m4a` | SFX | 1.495 | 48000 | 2 | 126 | -16.23 | -5.38 | 0 | 0 / 0.133 | 0 | – |
| `celestial-cast.ogg` | SFX | 1.502 | 48000 | 2 | 85 | -16.01 | -5.46 | 0 | 0 / 0.113 | 0 | – |
| `celestial-hit.m4a` | SFX | 1.499 | 48000 | 2 | 126 | -17.55 | -3.37 | 0 | 0 / 0.358 | 0 | – |
| `celestial-hit.ogg` | SFX | 1.505 | 48000 | 2 | 59 | -15.98 | -4.15 | 0 | 0 / 0.318 | 0 | – |
| `chronos-cast.m4a` | SFX | 1.49 | 48000 | 2 | 125 | -16.2 | -6.18 | 0 | 0.001 / 0.04 | 0 | – |
| `chronos-cast.ogg` | SFX | 1.496 | 48000 | 2 | 81 | -15.99 | -6.15 | 0 | 0.001 / 0.037 | 0 | – |
| `chronos-hit.m4a` | SFX | 1.512 | 48000 | 2 | 126 | -16.06 | -6.93 | 0 | 0.004 / 0.665 | 0 | – |
| `chronos-hit.ogg` | SFX | 1.518 | 48000 | 2 | 66 | -15.97 | -6.54 | 0 | 0.003 / 0.663 | 0 | – |
| `frost-cast.m4a` | SFX | 1.498 | 48000 | 2 | 130 | -16.25 | -1.68 | 0 | 0 / 0.556 | 0 | – |
| `frost-cast.ogg` | SFX | 1.505 | 48000 | 2 | 53 | -16.07 | -1.46 | 0 | 0.001 / 0.539 | 0 | – |
| `frost-eissplitter-cast.m4a` | SFX | 2.016 | 48000 | 2 | 129 | -16.78 | -1.17 | 0 | 0 / 0.079 | 0 | – |
| `frost-eissplitter-cast.ogg` | SFX | 2.023 | 48000 | 2 | 70 | -16.37 | -1.07 | 0 | 0 / 0.069 | 0 | – |
| `frost-hit.m4a` | SFX | 1.505 | 48000 | 2 | 126 | -16.14 | -1.88 | 0 | 0 / 0.401 | 0 | – |
| `frost-hit.ogg` | SFX | 1.512 | 48000 | 2 | 57 | -15.99 | -2.03 | 0 | 0 / 0.407 | 0 | – |
| `inferno-cast.m4a` | SFX | 1.5 | 48000 | 2 | 129 | -16.54 | -1.31 | 0 | 0 / 0.477 | 0 | – |
| `inferno-cast.ogg` | SFX | 1.507 | 48000 | 2 | 45 | -16.53 | -1.86 | 0 | 0 / 0.424 | 0 | – |
| `inferno-hit.m4a` | SFX | 1.495 | 48000 | 2 | 128 | -16.09 | -3.4 | 0 | 0 / 0.419 | 0 | – |
| `inferno-hit.ogg` | SFX | 1.501 | 48000 | 2 | 48 | -16.04 | -3.07 | 0 | 0 / 0.4 | 0 | – |
| `nature-cast.m4a` | SFX | 1.494 | 48000 | 2 | 127 | -17.9 | -1.11 | 0 | 0 / 0.238 | 0 | – |
| `nature-cast.ogg` | SFX | 1.5 | 48000 | 2 | 62 | -18.48 | -1.1 | 0 | 0 / 0.217 | 0 | – |
| `nature-hit.m4a` | SFX | 1.495 | 48000 | 2 | 128 | -21.65 | -1.04 | 0 | 0 / 0.031 | 0 | – |
| `nature-hit.ogg` | SFX | 1.501 | 48000 | 2 | 62 | -21.36 | -1.13 | 0 | 0 / 0.011 | 0 | – |
| `reaction-wildfire.m4a` | SFX | 2.434 | 48000 | 2 | 127 | -15.99 | -7.39 | 0 | 0.004 / 0.243 | 0 | – |
| `reaction-wildfire.ogg` | SFX | 2.441 | 48000 | 2 | 61 | -16.01 | -6.16 | 0 | 0.004 / 0.224 | 0 | – |
| `tempest-cast.m4a` | SFX | 1.502 | 48000 | 2 | 127 | -16.24 | -6.66 | 0 | 0 / 0.64 | 0 | – |
| `tempest-cast.ogg` | SFX | 1.509 | 48000 | 2 | 57 | -15.97 | -6.24 | 0 | 0.001 / 0.663 | 0 | – |
| `tempest-hit.m4a` | SFX | 1.506 | 48000 | 2 | 128 | -16.25 | -3.01 | 0 | 0 / 0.928 | 0 | – |
| `tempest-hit.ogg` | SFX | 1.513 | 48000 | 2 | 57 | -15.99 | -3.3 | 0 | 0 / 0.913 | 0 | – |
| `umbra-cast.m4a` | SFX | 1.493 | 48000 | 2 | 125 | -16 | -5.33 | 0 | 0.001 / 0.531 | 0 | – |
| `umbra-cast.ogg` | SFX | 1.5 | 48000 | 2 | 59 | -16.08 | -5.1 | 0 | 0.004 / 0.531 | 0 | – |
| `umbra-hit.m4a` | SFX | 1.496 | 48000 | 2 | 130 | -16.13 | -2.08 | 0 | 0 / 0.921 | 0 | – |
| `umbra-hit.ogg` | SFX | 1.502 | 48000 | 2 | 57 | -15.96 | -2.09 | 0 | 0 / 0.902 | 0 | – |
| `battle.m4a` | Musik | 58.746 | 48000 | 2 | 112 | -18.08 | -5.07 | 8.8 | 0.002 / 0.029 | 0 | 0.0007 / 35.08 |
| `battle.ogg` | Musik | 58.752 | 48000 | 2 | 82 | -18 | -5.18 | 8.8 | 0.002 / 0.023 | 0 | 0.0004 / 34.15 |
| `boss-draft.m4a` | Musik | 58.08 | 48000 | 2 | 112 | -18.09 | -3.98 | 15.7 | 0.002 / 0.019 | 0 | 0.0004 / 35.71 |
| `boss-draft.ogg` | Musik | 58.087 | 48000 | 2 | 76 | -17.99 | -3.97 | 15.7 | 0.002 / 0.005 | 0 | 0.0013 / 34.19 |
| `defeat.m4a` | Musik | 14.254 | 48000 | 2 | 112 | -18.01 | -2.84 | 17.6 | 0 / 0.018 | 0 | 0.0044 / 32.07 |
| `defeat.ogg` | Musik | 14.261 | 48000 | 2 | 94 | -18 | -2.82 | 17.6 | 0.002 / 0 | 0 | 0.0052 / 30.04 |
| `tutorial.m4a` | Musik | 59.292 | 48000 | 2 | 112 | -18.04 | -1.8 | 7.1 | 0.001 / 0.014 | 0 | 0.0011 / 28.1 |
| `tutorial.ogg` | Musik | 59.299 | 48000 | 2 | 88 | -18 | -2.08 | 7.1 | 0.001 / 0 | 0 | 0.0016 / 26.14 |
| `victory.m4a` | Musik | 10.557 | 48000 | 2 | 112 | -18.14 | -5.67 | 3.3 | 0.001 / 0.003 | 0 | 0.0005 / 30.53 |
| `victory.ogg` | Musik | 10.564 | 48000 | 2 | 79 | -17.98 | -5.51 | 3.3 | 0.001 / 0 | 0 | 0.0037 / 30.49 |

**Im Ziel (±1 LU, ≤ −1 dBTP, kein Clipping):** 20 von 23 Klängen in beiden Formaten.
**Abweichungen:** `nature-cast` (−18,5/−17,9 LUFS), `nature-hit` (−21,4/−21,7 LUFS), `celestial-hit.m4a`
(−17,55 LUFS; der AAC-Kodierer schneidet Höhen ab, die K-Gewichtung zählt sie mit). Alle Dateien halten
True Peak ≤ −1 dBTP und haben keine geclippten Abtastwerte.

**Größe:** 46 Dateien, **5.636.730 Bytes** (Opus 2.297.088 B, AAC 3.339.642 B); der Browser lädt nur ein Format.
Ein Kampf lädt höchstens: Musik der Kampfart + Sieg + Niederlage + Zauber der Hand/Kartendefinitionen + Wildfeuer
(etwa 1 MB in Opus, davon 0,6 MB Kampfmusik).

## Einbindung

`client/src/audio/cues.ts` (Schlüssel → Datei + prozeduraler Rückfall), `client/src/audio/combatAudio.ts`
(Laden, Abspielen, Schleife, Rückfall, Zuordnung Ereignis → Cue). Zuordnung der Dateien:

| Cue | Datei | Herkunft |
|---|---|---|
| `spell.<alle drei Zauber der Schule>.cast` | `sfx/<schule>-cast` | Schul-Wirkklang (8 Schulen) |
| `spell.<alle drei Zauber der Schule>.hit` | `sfx/<schule>-hit` | Schul-Trefferklang (8 Schulen) |
| `spell.frost.eissplitter.cast` | `sfx/frost-eissplitter-cast` | Probe Eissplitter (eigene Datei statt Schuldatei) |
| `reaction.wildfire` | `sfx/reaction-wildfire` | Serie Abschnitt 1 |
| `music.battle` / `music.boss` / `music.tutorial` | `music/battle` / `music/boss-draft` / `music/tutorial` | Probe, Probe (Entwurf), Serie |
| `music.victory` / `music.defeat` | `music/victory` / `music/defeat` | Serie |
| alle `enemy.*`, `ui.*`, übrige `reaction.*`, `result.levelup`, `transition.enter` | – | nur prozedural |

## Laden erst bei Kampfbeginn (geprüft am Build, 26.12.2026)

- `npm run build`: in `public/assets/` liegt keine Audiodatei (`.ogg/.m4a/.mp3`: 0 Treffer); `public/index.html`
  enthält weder `audio` noch ein `preload` auf Audio. Vite kopiert `client/public/audio/` nur nach `public/audio/`
  (gitignored), ohne Verweis aus HTML oder JS-Importen.
- Der Code (`combatAudio`, Basis `/audio/`) liegt im nachgeladenen Chunk `WorldScreen-*.js`, nicht in `main-*.js`
  (geprüft mit `grep` auf den Build).
- Abgerufen wird eine Datei erst über `fetch` in `CombatAudio.load`, ausgelöst von `enterBattleAudio` beim Start
  der Arena-Szene (`BattleScene.create`) bzw. beim ersten Abspielen eines Cues. Der Service Worker cacht `/audio/`
  nicht (nur `/assets`, `/art`, `/icons`, `/fonts`); es gilt der normale HTTP-Cache.
- Nicht geprüft: das tatsächliche Netzprotokoll in einem Browser während eines Kampfes. Kein E2E-Test zählt
  Audioabrufe; ob in den E2E-Läufen ein AudioContext lief und Dateien geladen wurden, ist nicht erhoben.
