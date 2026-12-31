// Demo verisiyle ekran görüntüleri: node scripts/shots.js [ad,ad]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { boot } from '../test/helpers.js';
import { seedDemo } from '../server/demo.js';
const t = await boot(); seedDemo(t.app.store); mkdirSync('artifacts/shots', { recursive: true });
const mid = t.app.store.get("SELECT MAX(id) id FROM meetings WHERE title='Ürün haftalık' AND status='done'").id, plan = t.app.store.get("SELECT MIN(id) id FROM meetings WHERE status='planned'").id;
const V = { panel: '#/', toplanti: `#/m/${mid}`, hazirlik: `#/m/${plan}`, takvim: '#/takvim', isler: '#/isler', gizlilik: '#/gizlilik', akis: `#/akis/${mid}`, ema: '#/ema' };
const only = process.argv[2]?.split(','), b = await chromium.launch({ channel: 'chrome', headless: true });
const open = async (skip, w = 1440, h = 900) => { const p = await (await b.newContext({ viewport: { width: w, height: h }, locale: 'tr-TR' })).newPage(); p.on('pageerror', (e) => console.log('HATA', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('KONSOL', m.text())); if (skip) await p.addInitScript(() => sessionStorage.setItem('pars.intro', '1')); return p; };
await Promise.all([
  ...Object.entries(V).filter(([n]) => !only || only.includes(n)).map(async ([n, u]) => { const p = await open(true); await p.goto(`${t.base}/${u}`); await p.waitForTimeout(1300); await p.screenshot({ path: `artifacts/shots/${n}.png` }); }),
  (!only || only.includes('giris')) && (async () => { const p = await open(false); await p.goto(t.base); await p.waitForSelector('#intro.play'); for (const [i, ms] of [[1, 450], [2, 500], [3, 1500]]) { await p.waitForTimeout(ms); await p.screenshot({ path: `artifacts/shots/giris-${i}.png` }); } })(),
]);
await b.close(); await t.close(); process.exit(0);
