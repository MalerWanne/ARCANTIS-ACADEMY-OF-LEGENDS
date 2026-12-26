import { describe, expect, it, vi } from 'vitest';
import { battleAssetKeys, loadBattleAssets, parseBattleManifest, type BattleAssetDeps } from './assets';

const fakeCanvas = (key: string) => ({ fallbackFor: key }) as unknown as HTMLCanvasElement;
const fakeImage = (url: string) => ({ src: url }) as unknown as HTMLImageElement;

function deps(over: Partial<BattleAssetDeps> = {}) {
  const installed = new Map<string, unknown>();
  const report = vi.fn();
  const d: BattleAssetDeps = {
    manifest: async () => ({ version: 1, files: {} }),
    loadImage: async (url) => fakeImage(url),
    install: (key, src) => { installed.set(key, src); },
    paint: (key) => fakeCanvas(key),
    report,
    ...over,
  };
  return { d, installed, report };
}

describe('battleAssetKeys', () => {
  it('Arena-Hintergrund, Boden, Kampfkreis und gemeinsame Effekte; je Gegner die Teile seines Rigs, ohne Doppelungen', () => {
    const keys = battleAssetKeys('training', ['training_dummy', 'training_dummy']);
    expect(keys).toEqual(expect.arrayContaining(['arena:training:backdrop', 'arena:training:floor', 'arena:training:circle', 'battle:mote', 'battle:crystal', 'enemy:training_dummy:torso', 'enemy:training_dummy:head']));
    expect(keys.filter((k) => k === 'enemy:training_dummy:torso')).toHaveLength(1);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('Teile eines Gegners laden über das Manifest (Datei enemies/<key>/<teil>.webp), fehlende werden gemalt', async () => {
    const urls: string[] = [];
    const res = await loadBattleAssets('training', {
      manifest: async () => ({ version: 1, files: { 'enemy:training_dummy:head': 'enemies/training_dummy/head.webp' } }),
      loadImage: async (url) => { urls.push(url); return { url } as unknown as HTMLImageElement; },
      install: () => undefined, paint: () => null, report: () => undefined,
    }, ['training_dummy']);
    expect(urls).toEqual(['/battle/enemies/training_dummy/head.webp']);
    expect(res.missing).toContain('enemy:training_dummy:torso');
    expect(res.missing).not.toContain('enemy:training_dummy:head');
  });
});

describe('loadBattleAssets', () => {
  it('ohne Dateien im Manifest: jede Textur prozedural, missing vollständig, kein Wurf', async () => {
    const { d, installed, report } = deps();
    const res = await loadBattleAssets('library', d);
    const keys = battleAssetKeys('library');
    expect(res.ok).toBe(false);
    expect(res.missing.sort()).toEqual([...keys].sort());
    for (const k of keys) expect(installed.get(k)).toEqual({ fallbackFor: k });
    // Noch nicht gelieferte Bilder sind kein Fehler: gemeldet wird nur, was im Manifest steht und nicht lädt.
    expect(report).not.toHaveBeenCalled();
  });

  it('vorhandene Datei wird geladen und installiert; nur die übrigen fallen zurück', async () => {
    const { d, installed } = deps({ manifest: async () => ({ version: 1, files: { 'arena:training:floor': 'arena/training-floor.webp' } }) });
    const res = await loadBattleAssets('training', d);
    expect(installed.get('arena:training:floor')).toEqual({ src: '/battle/arena/training-floor.webp' });
    expect(res.missing).not.toContain('arena:training:floor');
    expect(res.missing).toContain('arena:training:backdrop');
  });

  it('Datei fehlt (404) oder ist kaputt → Ersatztextur, Schlüssel in missing, kein Wurf', async () => {
    const { d, installed } = deps({
      manifest: async () => ({ version: 1, files: { 'arena:training:floor': 'arena/floor.webp', 'battle:mote': 'fx/mote.webp' } }),
      loadImage: async (url) => { throw new Error(`404 ${url}`); },
    });
    const { report } = deps();
    const res = await loadBattleAssets('training', { ...d, report });
    expect(res.missing).toEqual(expect.arrayContaining(['arena:training:floor', 'battle:mote']));
    expect(installed.get('arena:training:floor')).toEqual({ fallbackFor: 'arena:training:floor' });
    // Fehlerprotokoll: genau die gescheiterten Dateien, einmal gesammelt.
    expect(report).toHaveBeenCalledTimes(1);
    expect([...report.mock.calls[0]![0]].sort()).toEqual(['arena:training:floor', 'battle:mote']);
  });

  it('Ladezeit überschritten → Ersatztextur statt Hängen', async () => {
    const { d, installed } = deps({
      manifest: async () => ({ version: 1, files: { 'battle:mote': 'fx/mote.webp' } }),
      loadImage: () => new Promise(() => undefined),
      timeoutMs: 20,
    });
    const res = await loadBattleAssets('training', d);
    expect(res.missing).toContain('battle:mote');
    expect(installed.get('battle:mote')).toEqual({ fallbackFor: 'battle:mote' });
  });

  it('Manifest nicht ladbar → alles prozedural, kein Wurf, Meldung', async () => {
    const { d, installed, report } = deps({ manifest: async () => { throw new TypeError('Failed to fetch'); } });
    const res = await loadBattleAssets('courtyard', d, ['frostling']);
    expect(res.ok).toBe(false);
    expect(report).toHaveBeenCalledWith(['battle/manifest.json']);
    expect(res.missing).toContain('enemy:frostling:body');
    expect(installed.size).toBe(battleAssetKeys('courtyard', ['frostling']).length);
  });

  it('auch ein scheiternder Ersatzmaler oder Installierer wirft nicht', async () => {
    const { d } = deps({ paint: () => { throw new Error('kein Canvas'); }, install: () => { throw new Error('Textur existiert'); } });
    await expect(loadBattleAssets('archive', d)).resolves.toMatchObject({ ok: false });
  });

  it('alles vorhanden → ok, missing leer, keine Fehlermeldung', async () => {
    const files = Object.fromEntries(battleAssetKeys('training').map((k) => [k, `${k.replace(/:/g, '-')}.webp`]));
    const { d, report } = deps({ manifest: async () => ({ version: 1, files }) });
    await expect(loadBattleAssets('training', d)).resolves.toEqual({ ok: true, missing: [] });
    expect(report).not.toHaveBeenCalled();
  });
});

describe('parseBattleManifest', () => {
  it('verwirft fremde Pfade (Pfadwechsel, absolute URLs) und Unsinn', () => {
    expect(parseBattleManifest({ version: 1, files: { a: '../geheim.png', b: 'https://fremd.example/x.png', c: '/abs.png', d: 'ok/bild.webp', e: 3 } }))
      .toEqual({ d: 'ok/bild.webp' });
    expect(parseBattleManifest(null)).toEqual({});
    expect(parseBattleManifest({ files: [] })).toEqual({});
  });
});
