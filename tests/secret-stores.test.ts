import { beforeAll, expect, test, vi } from 'vitest';
import { FakePdf, installFakes, log, resetLog } from './exportHarness';
import { pointKey, rectCells } from '../src/core/geometry';
import { normalizeParams } from '../src/core/params';
import { NO_RETOUCHES } from '../src/core/retouches';
import { STATE_IDS } from '../src/decor/ids';
import { floorOwners, openingsOf } from '../src/decor/openings';
import { secretStores } from '../src/decor/secretStores';
import { exportPdf, pdfPages } from '../src/export/pdf';
import { commonFrame, levelImageSvg } from '../src/export/levels';
import { exportSvg } from '../src/export/svgFile';
import { buildGeometry } from '../src/render/geometry';
import { normalizeRender } from '../src/render/options';
import { renderLevel } from '../src/render/svg';
import { levelOf, singleExport } from './helpers';

vi.mock('jspdf', () => ({ jsPDF: FakePdf }));
vi.mock('svg2pdf.js', () => ({}));
beforeAll(installFakes);

const seed = 'magasin';
const source = levelOf([{ x: 8, y: 8, w: 10, h: 8 }], [[{ x: 6, y: 12 }]], [{ x: 7, y: 12 }]);
source.doors[0]!.orientation = 'v';
const render = normalizeRender({ theme: 'flotilla', zoneBounds: 'marked' });
const retouches = { ...NO_RETOUCHES, functions: new Map([[0, 'false-store']]) };
const params = normalizeParams({ seed });

test('une réserve est un réduit traversable qui a exactement une porte', () => {
  const annexes = secretStores(source, seed, render, retouches)!;
  const { store, door, open, closed } = annexes.stores[0]!;
  expect(annexes.stores).toHaveLength(1);
  expect(store.shape.rect).toMatchObject({ w: 3, h: 3 });
  expect(door).toMatchObject({ kind: 'secret', forced: 'secret' });
  expect(annexes.level.connections).toContainEqual({
    id: 1, a: 0, b: store.id, via: { kind: 'direct', door: door.id }, isLoop: false,
  });
  const owners = floorOwners(annexes.level);
  const approach = openingsOf(annexes.level.rooms[0]!, owners);
  const outside = rectCells(store.shape.rect).filter(p => !floorOwners(source).has(pointKey(p)));
  expect(outside).toHaveLength(9);
  expect(openingsOf(store, owners)).toHaveLength(1);
  const takes = (p: typeof open, cell: { x: number; y: number }) => rectCells(p).some(c => pointKey(c) === pointKey(cell));
  expect(approach.filter(c => takes(closed, c) && !takes(open, c))).toHaveLength(1);
  expect(source.rooms).toHaveLength(1);
  expect(source.doors).toHaveLength(1);
  for (const state of STATE_IDS) {
    expect(secretStores(source, seed, { ...render, state }, retouches)).toEqual(annexes);
  }
});

test('plan joueur SVG et PNG : sol, grille, murs et cadre sont ceux du plan public', async () => {
  const ctx = singleExport(source, params, render, retouches);
  const frame = commonFrame(ctx);
  expect(frame).toEqual(buildGeometry(source).frame);
  const [file] = exportSvg(ctx);
  const player = await file!.blob.text();
  const pngInput = levelImageSvg(ctx.levels[0]!, frame, 40);
  const publicMap = renderLevel(source, seed, { ...render, decor: false });
  const gm = renderLevel(source, seed, render, { retouches, interactive: true });

  for (const layer of ['floor', 'grid', 'walls']) {
    const extract = (svg: string) => svg.match(new RegExp(`<[^>]+ class="${layer}"[^>]+>`))?.[0];
    expect(extract(publicMap), layer).toBeDefined();
    expect(extract(player)).toBe(extract(publicMap));
    expect(extract(pngInput)).toBe(extract(publicMap));
  }
  expect(player).not.toContain('door-secret');
  expect(pngInput).not.toContain('door-secret');
  expect(player).not.toMatch(/<text[^>]*>1<\/text>/);
  expect(gm).toContain('door-secret');
  expect(gm).toMatch(/<text[^>]*>1<\/text>/);
  expect(gm).not.toMatch(/data-(door|room|label-room)="1"/);
  expect(gm.match(/<path class="floor"[^>]+>/)?.[0]).not.toBe(player.match(/<path class="floor"[^>]+>/)?.[0]);
  const furniture = (svg: string) => [...(svg.split('\n').find(line => line.includes('<g class="decor"')) ?? '')
    .matchAll(/<g fill="[^"]+" stroke="[^"]+" stroke-width="[^"]+" stroke-linejoin="round" stroke-linecap="round">.*?<\/g>/g)]
    .map(([symbol]) => symbol);
  const playerFurniture = furniture(player);
  const gmFurniture = furniture(gm);
  expect(playerFurniture.length).toBeGreaterThan(1);
  // Le seul objet du magasin qui change de dessin est le râtelier.
  expect(playerFurniture.filter(symbol => !gmFurniture.includes(symbol))).toHaveLength(1);
  expect(gmFurniture.length).toBeGreaterThan(playerFurniture.length);

});

test('le PDF MJ cadre et nomme la réserve, les PDF joueurs la masquent', async () => {
  const ctx = singleExport(source, params, render, retouches);
  const settings = { paper: 'a4', cellMm: 25.4, maskRooms: true } as const;
  const [plan, legend] = pdfPages('plan-mj', ctx, settings);
  const annexes = secretStores(source, seed, render, retouches)!;
  expect(plan?.spec.view).toEqual(buildGeometry(annexes.level).frame);
  expect(legend?.legend?.lines).toContain('1. Réserve secrète');
  expect(pdfPages('salles', ctx, settings).every(p => !p.spec.label.includes('Réserve secrète'))).toBe(true);
  expect(pdfPages('grand-format', ctx, settings).map(p => p.spec)).toEqual(
    pdfPages('grand-format', singleExport(source, params, render, NO_RETOUCHES), settings).map(p => p.spec),
  );
  for (const kind of ['plan-mj', 'grand-format', 'salles'] as const) {
    resetLog();
    await exportPdf(kind, ctx, settings);
    const images = log.filter(item => (item as unknown[])[0] === 'svg');
    expect(images.length).toBeGreaterThan(0);
    expect(JSON.stringify(images).includes('door-secret')).toBe(kind === 'plan-mj');
  }
});

test('en l’absence de place, le meuble garde sa cache miniature', () => {
  const tight = { ...source, bounds: { x: 7, y: 8, w: 12, h: 8 } };
  expect(secretStores(tight, seed, render, retouches)).toBeUndefined();
  expect(secretStores(source, seed, { ...render, decor: false }, retouches)).toBeUndefined();
  const player = renderLevel(tight, seed, render, { retouches });
  const gm = renderLevel(tight, seed, render, { retouches, revealSecrets: true });
  expect(gm).not.toContain('door-secret');
  expect(gm).not.toBe(player);
});
