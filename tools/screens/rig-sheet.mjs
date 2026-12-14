// Kontaktbogen des Richtungs-Rigs: alle Frisuren × fünf Ansichten (groß und in Spielgröße).
// node tools/screens/rig-sheet.mjs [hair|outfit|npc|all]  → screenshots/rig-sheet-<set>.png
// Lädt rigSvg.ts über Vite (SSR, ohne Dev-Server) und rendert die Seite mit Chromium.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const out = `${root}screenshots`;
mkdirSync(out, { recursive: true });
const which = process.argv[2] ?? 'all';
/** Breite der großen Figur in px (Detailprüfung: BIG=400). */
const BIG = Number(process.env.BIG ?? 150);

const vite = await createServer({ configFile: `${root}client/vite.config.ts`, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
const { characterSvg } = await vite.ssrLoadModule('/src/game/sprites.ts');
const { VIEWS } = await vite.ssrLoadModule('/src/game/rig/views.ts');
const data = await vite.ssrLoadModule('/@fs' + `${root}shared/src/data.ts`);
const npcs = (await vite.ssrLoadModule('/@fs' + `${root}content/npcs.json`)).default.npcs;
await vite.close();

const O = data.CHARACTER_OPTIONS;
const pick = (field, i) => O[field][i % O[field].length].key;
const schools = data.SCHOOLS.map((s) => s.key);
const url = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Zeilen: Beschriftung + Figur (Aussehen, Schule, Extras). */
function rows(set) {
  if (set === 'hair') {
    return O.hair.map((h, i) => ({
      label: `${h.key} · ${pick('hairColor', i)} · ${pick('outfit', i)} · ${pick('body', i)} · ${pick('face', i)}`,
      ap: { body: pick('body', i), skin: pick('skin', i), face: pick('face', i), eyes: pick('eyes', i), eyeColor: pick('eyeColor', i), hair: h.key, hairColor: pick('hairColor', i), outfit: pick('outfit', i), robeColor: pick('robeColor', i) },
      school: schools[i % schools.length], extras: {},
    }));
  }
  if (set === 'outfit') {
    const list = [];
    O.outfit.forEach((o, i) => O.robeColor.slice(i * 2, i * 2 + 2).forEach((rc, j) => list.push({
      label: `${o.key} · ${rc.key} · ${schools[(i * 2 + j) % schools.length]}`,
      ap: { body: pick('body', i + j), skin: pick('skin', i * 2 + j + 3), face: pick('face', i + 2 * j), eyes: pick('eyes', i * 2 + j), eyeColor: pick('eyeColor', i + 3), hair: pick('hair', i * 3 + j), hairColor: pick('hairColor', i * 2 + j + 1), outfit: o.key, robeColor: rc.key },
      school: schools[(i * 2 + j) % schools.length], extras: {},
    })));
    return list;
  }
  return npcs.map((n) => ({ label: n.name, ap: n.appearance, school: n.school, extras: n.extras }));
}

function page(set) {
  const cells = rows(set).map((r) => {
    const figs = VIEWS.map((v) => {
      const src = url(characterSvg(r.ap, r.school, r.extras, v));
      return `<div class="cell"><img class="big" src="${src}"><img class="small" src="${src}"><span>${v}</span></div>`;
    }).join('');
    return `<div class="row"><div class="label">${r.label}</div>${figs}</div>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:12px;background:#1a1d2e;font:12px sans-serif;color:#e9dfc8}
    .row{display:flex;align-items:flex-end;gap:6px;border-bottom:1px solid #333a55;padding:4px 0}
    .label{width:150px;align-self:center}
    .cell{display:flex;align-items:flex-end;gap:2px;background:radial-gradient(#3a4260,#23283d);padding:2px 4px;position:relative}
    .big{width:${BIG}px;height:${BIG * 1.5}px}.small{width:48px;height:72px}
    .cell span{position:absolute;top:2px;left:4px;color:#8b93b5}
  </style></head><body>${cells}</body></html>`;
}

const executablePath = process.env.PW_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const tab = await browser.newPage({ viewport: { width: Math.max(1200, 200 + BIG * 5 + 300), height: 800 }, deviceScaleFactor: 1 });
for (const set of which === 'all' ? ['hair', 'outfit', 'npc'] : [which]) {
  await tab.setContent(page(set));
  await tab.waitForFunction(() => [...globalThis.document.images].every((i) => i.complete && i.naturalWidth > 0));
  const file = `${out}/rig-sheet-${set}.png`;
  await tab.screenshot({ path: file, fullPage: true });
  console.log(file);
}
await browser.close();
