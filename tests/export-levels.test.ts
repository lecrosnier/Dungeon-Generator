import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { FakePdf, blobs, downloads, installFakes, log, logBlobs, logHash, resetLog } from './exportHarness';

vi.mock('jspdf', () => ({ jsPDF: FakePdf }));
vi.mock('svg2pdf.js', () => ({}));

import type { GenerationParams } from '../src/core/model';
import { normalizeParams } from '../src/core/params';
import { NO_RETOUCHES } from '../src/core/retouches';
import { levelName, type DungeonStack } from '../src/core/stack';
import { addLevel } from '../src/core/stackOps';
import { stackToQuery } from '../src/core/stackQuery';
import type { ThemeId } from '../src/decor/ids';
import { roomNames } from '../src/decor/names';
import { DOWNLOAD_GAP_MS, downloadBlobs } from '../src/export/download';
import { legendLines } from '../src/export/legend';
import { levelFileNames, tilePages } from '../src/export/pages';
import { rectCells, type Rect } from '../src/core/geometry';
import { Rng } from '../src/core/rng';
import { buildGeometry } from '../src/render/geometry';
import { WOVEN_FILL_DISTANCE, WOVEN_MAX_POCKET } from '../src/render/parts/hatching';
import { exteriorLayout, frameMargin } from '../src/render/parts/exterior';
import { exportPdf, pdfPages } from '../src/export/pdf';
import { commonFrame } from '../src/export/levels';
import { exportPng } from '../src/export/png';
import { exportSvg } from '../src/export/svgFile';
import { generate } from '../src/gen/generate';
import { DEFAULT_RENDER, normalizeRender } from '../src/render/options';
import { computeView, exportContext, selectFloorQuery } from '../src/ui/app';
import { CASES } from './exportCases';
import { SINGLE_LEVEL_EXPORTS } from './fixtures/exportSingleLevel';
import { singleExport } from './helpers';

beforeAll(installFakes);

const A4 = { paper: 'a4', cellMm: 25.4, maskRooms: true } as const;

describe('un seul niveau : exports identiques à ceux d\'avant les multi-niveaux', () => {
  const expected = SINGLE_LEVEL_EXPORTS;
  for (const [name, [p, r]] of Object.entries(CASES)) {
    test(name, async () => {
      const params = normalizeParams(p);
      const ctx = singleExport(generate(params).levels[0]!, params, normalizeRender(r), NO_RETOUCHES);
      const got: Record<string, string> = {};
      for (const kind of ['plan-mj', 'grand-format', 'salles'] as const) {
        resetLog();
        await exportPdf(kind, ctx, A4, (d, t) => log.push(['progress', d, t]));
        expect(log.filter((c) => (c as unknown[])[0] === 'svg').length).toBeGreaterThan(0);
        got[`${name}/${kind}`] = logHash();
      }
      resetLog();
      await exportPdf('salles', ctx, { paper: 'a3', cellMm: 12, maskRooms: false });
      got[`${name}/salles-a3`] = logHash();
      for (const grid of [false, true]) {
        resetLog();
        const files = await exportPng(ctx, { pxPerCell: 40, grid });
        expect(files).toHaveLength(1);
        log.push(['png', await files[0]!.blob.text()]);
        await logBlobs();
        got[`${name}/png-${grid}`] = logHash();
      }
      resetLog();
      const svgs = exportSvg(ctx);
      expect(svgs).toHaveLength(1);
      log.push(['svg', await svgs[0]!.blob.text()]);
      got[`${name}/svg`] = logHash();
      expect(Object.entries(got).filter(([k, v]) => v !== expected[k]).map(([k]) => k)).toEqual([]);
    });
  }

  test('le contexte d\'export d\'une vue à un niveau : pas d\'escalier, le niveau affiché', () => {
    const view = computeView('seed=solo&salles=8&theme=crypt', () => 'x', { fresh: true });
    const ctx = exportContext(view)!;
    expect(ctx.levels).toHaveLength(1);
    expect(ctx.levels[0]).toMatchObject({ floor: 0, level: view.dungeon.levels[0], params: view.params, render: view.render, stairs: [] });
    expect(ctx.levels[0]!.retouches).toBe(view.retouches);
  });
});

function ground(seed: string, p: Partial<GenerationParams>, theme: ThemeId | 'none'): DungeonStack {
  return {
    levels: [{ floor: 0, params: normalizeParams({ seed, roomCount: 10, ...p }), ambiance: { theme, state: 'active', decor: true, environment: 'underground' }, retouchesQuery: '' }],
    stairways: [],
  };
}

const seedFor = (name: string) => (floor: number) => `${name}/${floor}`;

/** Vue (et contexte d'export) d'une pile, telle que l'ouvre le lien. */
function open(stack: DungeonStack) {
  const view = computeView(stackToQuery(stack, DEFAULT_RENDER), () => 'x', { fresh: true });
  return { view, ctx: exportContext(view)! };
}

/** Étage 1, rez-de-chaussée, sous-sol 1 ; thème nain. */
const three = () => open(addLevel(addLevel(ground('exp3', {}, 'dwarf'), 'up', seedFor('exp3')), 'down', seedFor('exp3')));
/** Rez-de-chaussée et sous-sol 1, crypte. */
const two = () => open(addLevel(ground('exp2', {}, 'crypt'), 'down', seedFor('exp2')));

describe('plusieurs niveaux', () => {
  afterEach(() => vi.useRealTimers());

  test('contexte : tous les niveaux, du plus haut au plus bas, avec leurs escaliers', () => {
    const { ctx } = three();
    expect(ctx.levels.map((l) => l.floor)).toEqual([1, 0, -1]);
    expect(ctx.levels.every((l) => l.stairs.length > 0)).toBe(true);
    expect(ctx.levels[1]!.stairs.map((s) => s.end).sort()).toEqual(['bottom', 'top']);
  });

  test('Plan MJ : un plan par niveau puis une Légende par niveau ; pied de page avec le nom du niveau', async () => {
    const { ctx } = three();
    const pages = pdfPages('plan-mj', ctx, A4);
    expect(pages.map((p) => [p.src.floor, p.spec.label, p.footerLevel])).toEqual([
      [1, 'Plan', 'Étage 1'], [0, 'Plan', 'Rez-de-chaussée'], [-1, 'Plan', 'Sous-sol 1'],
      [1, 'Légende', 'Étage 1'], [0, 'Légende', 'Rez-de-chaussée'], [-1, 'Légende', 'Sous-sol 1'],
    ]);
    expect(pages[3]!.legend!.title).toBe('Étage 1 — Forteresse naine');
    expect(pages[3]!.legend!.lines.slice(-1)).toEqual(['A▼ vers Rez-de-chaussée']);
    // un niveau du milieu liste les deux escaliers
    expect(pages[4]!.legend!.lines.slice(-2)).toEqual(['A▲ vers Étage 1', 'B▼ vers Sous-sol 1']);
    expect(pages[5]!.legend!.lines.slice(-1)).toEqual(['B▲ vers Rez-de-chaussée']);

    resetLog();
    await exportPdf('plan-mj', ctx, A4);
    const texts = log.filter((c) => (c as unknown[])[0] === 'text').map((c) => (c as unknown[])[1] as string);
    const footers = texts.filter((s) => s.startsWith('seed '));
    expect(footers).toHaveLength(6);
    expect(footers[0]).toBe('seed exp3/1 · 6 salles · v2 · Étage 1 · Plan · 1/6');
    expect(footers[5]).toMatch(/ · Sous-sol 1 · Légende · 6\/6$/);
    // flèches dessinées en triangles (hors Latin-1), texte autour
    expect(log.filter((c) => (c as unknown[])[0] === 'triangle')).toHaveLength(4);
    expect(texts).toContain(' vers Sous-sol 1');
    expect(texts.some((s) => s.includes('?'))).toBe(false);
  });

  test('légende : « A▼ vers Sous-sol 1 » et « A▲ vers Rez-de-chaussée » ; noms des salles comme le décor', () => {
    const { view, ctx } = two();
    const pages = pdfPages('plan-mj', ctx, A4).filter((p) => p.legend);
    expect(pages.map((p) => p.legend!.title)).toEqual(['Rez-de-chaussée — Crypte', 'Sous-sol 1 — Crypte']);
    expect(pages[0]!.legend!.lines.at(-1)).toBe('A▼ vers Sous-sol 1');
    expect(pages[1]!.legend!.lines.at(-1)).toBe('A▲ vers Rez-de-chaussée');
    // salles : mêmes noms que le menu de l'aperçu (préférence des salles d'escalier descendant)
    for (const [i, floor] of [0, -1].entries()) {
      const v = computeView(selectFloorQuery(view, floor), () => 'x');
      const names = roomNames(v.dungeon.levels[0]!, v.params.seed, v.render.theme, v.retouches, v.downRooms);
      expect(pages[i]!.legend!.lines.slice(0, -1)).toEqual(legendLines(v.dungeon.levels[0]!, names));
    }
  });

  test('sans thème : une Légende par niveau avec ses escaliers, titrée du niveau', () => {
    const { ctx } = open(addLevel(ground('exp0', {}, 'none'), 'down', seedFor('exp0')));
    const legends = pdfPages('plan-mj', ctx, A4).filter((p) => p.legend).map((p) => p.legend!);
    expect(legends).toEqual([
      { title: 'Rez-de-chaussée', lines: ['A▼ vers Sous-sol 1'] },
      { title: 'Sous-sol 1', lines: ['A▲ vers Rez-de-chaussée'] },
    ]);
  });

  test('une salle par page : salles de chaque niveau à la suite, titre « Sous-sol 1 — 3. Caserne »', () => {
    const { ctx } = two();
    const pages = pdfPages('salles', ctx, A4);
    const floors = pages.map((p) => p.src.floor);
    expect(floors).toEqual([...floors].sort((a, b) => b - a));
    expect(new Set(floors)).toEqual(new Set([0, -1]));
    const basement = pages.filter((p) => p.src.floor === -1);
    expect(basement[0]!.spec.label).toMatch(/^Sous-sol 1 — 1\. \S/);
    expect(basement.every((p) => p.spec.label.startsWith('Sous-sol 1 — ') && p.footerLevel === 'Sous-sol 1')).toBe(true);
    expect(pages.find((p) => p.src.floor === 0)!.spec.label).toMatch(/^Rez-de-chaussée — 1\. /);
  });

  test('grand format : assemblage puis tuiles de chaque niveau, à la suite', () => {
    const { ctx } = three();
    const pages = pdfPages('grand-format', ctx, A4);
    const groups = [1, 0, -1].map((f) => pages.filter((p) => p.src.floor === f));
    expect(groups.flat()).toEqual(pages);
    for (const [k, g] of groups.entries()) {
      expect(g[0]!.spec.label).toBe('Assemblage');
      expect(g.slice(1).every((p) => /^[A-Z]+\d+$/.test(p.spec.label))).toBe(true);
      expect(g.every((p) => p.footerLevel === levelName([1, 0, -1][k]!))).toBe(true);
    }
  });

  test('PNG : une image par niveau, même taille et même cadre (rectangle englobant)', async () => {
    const { ctx } = three();
    blobs.length = 0;
    const files = await exportPng(ctx, { pxPerCell: 20, grid: true });
    expect(files.map((f) => f.floor)).toEqual([1, 0, -1]);
    const frame = commonFrame(ctx);
    const pngs = await Promise.all(files.map((f) => f.blob.text()));
    expect(new Set(pngs)).toEqual(new Set([`png ${frame.w * 20}x${frame.h * 20}`]));
    const svgs = await Promise.all(blobs.map((b) => b.text()));
    expect(svgs).toHaveLength(3);
    const root = `viewBox="${frame.x} ${frame.y} ${frame.w} ${frame.h}" width="${frame.w * 20}" height="${frame.h * 20}"`;
    for (const s of svgs) expect(s.slice(0, 200)).toContain(root);
    expect(svgs.every((s) => s.includes('class="stairways"'))).toBe(true);
    blobs.length = 0;
    // le cadre englobe celui de chaque niveau, et pas plus
    const own = ctx.levels.map((e) => commonFrame({ levels: [e] }));
    expect(Math.min(...own.map((r) => r.x))).toBe(frame.x);
    expect(Math.min(...own.map((r) => r.y))).toBe(frame.y);
    expect(Math.max(...own.map((r) => r.x + r.w))).toBe(frame.x + frame.w);
    expect(Math.max(...own.map((r) => r.y + r.h))).toBe(frame.y + frame.h);
  });

  test('cadre commun couvert en entier sur chaque niveau : papier, roche du Plan bleu, sol extérieur', async () => {
    const rect = (svg: string, cls: string) => new RegExp(`<rect class="${cls}" x="([-\\d.]+)" y="([-\\d.]+)" width="([-\\d.]+)" height="([-\\d.]+)"`).exec(svg)?.slice(1).map(Number);
    for (const render of [{ style: 'blueprint' as const }, { style: 'ink-woven' as const, rockTone: true }, { style: 'plain' as const, rockTone: true }]) {
      const stack = addLevel(ground('expf', { symmetric: true }, 'castle'), 'up', seedFor('expf'));
      stack.levels = stack.levels.map((l) => ({ ...l, ambiance: { ...l.ambiance, environment: 'grass' } }));
      const view = computeView(stackToQuery(stack, normalizeRender(render)), () => 'x', { fresh: true });
      const ctx = exportContext(view);
      const frame = commonFrame(ctx);
      const own = ctx.levels.map((e) => commonFrame({ levels: [e] }));
      // niveaux de tailles différentes : au moins un cadre plus petit que le cadre commun
      expect(own.some((r) => r.w * r.h < frame.w * frame.h)).toBe(true);
      const box = [frame.x, frame.y, frame.w, frame.h];
      for (const f of exportSvg(ctx)) {
        const svg = await f.blob.text();
        expect(rect(svg, 'paper')).toEqual(box);
        if (render.style === 'blueprint') expect(rect(svg, 'rock')).toEqual(box);
        // sol extérieur jusqu'aux bords du cadre commun : première rangée entière (pas en Plan bleu, qui garde son fond)
        if (render.style !== 'blueprint') expect(svg).toContain(`<path class="ground" d="M${frame.x} ${frame.y}h${frame.w}v1h-${frame.w}z`);
        else expect(svg).toContain('class="exterior grass"');
      }
    }
  });

  test('SVG : un fichier par niveau, même cadre commun', async () => {
    const { ctx } = three();
    const frame = commonFrame(ctx);
    const files = exportSvg(ctx);
    expect(files.map((f) => f.floor)).toEqual([1, 0, -1]);
    for (const f of files) {
      expect((await f.blob.text()).slice(0, 200)).toContain(`viewBox="${frame.x} ${frame.y} ${frame.w} ${frame.h}" width="${frame.w * 100}"`);
    }
  });

  test('fichiers nommés par niveau, téléchargés l\'un après l\'autre', async () => {
    const { ctx } = three();
    const named = levelFileNames(exportSvg(ctx), 'exp3', 'vtt', 'png');
    expect(named.map((f) => f.name)).toEqual([
      'donjon-exp3-vtt-etage-1.png', 'donjon-exp3-vtt-rez-de-chaussee.png', 'donjon-exp3-vtt-sous-sol-1.png',
    ]);
    vi.useFakeTimers();
    downloads.length = 0;
    const done = downloadBlobs(named);
    expect(downloads).toEqual(['donjon-exp3-vtt-etage-1.png']);
    await vi.advanceTimersByTimeAsync(DOWNLOAD_GAP_MS);
    expect(downloads).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(DOWNLOAD_GAP_MS);
    await done;
    expect(downloads).toEqual(named.map((f) => f.name));
  });
});


describe('grand format : tuiles et décor extérieur', () => {
  const tileViews = (ctx: ReturnType<typeof singleExport>) =>
    pdfPages('grand-format', ctx, { paper: 'a4', cellMm: 40, maskRooms: true }).slice(1).map((p) => (p.spec as { view: Rect }).view);
  const covered = (views: Rect[], x: number, y: number) =>
    views.some((v) => x >= v.x && y >= v.y && x < v.x + v.w && y < v.y + v.h);

  for (const environment of ['grass', 'paving'] as const) {
    test(`${environment} : arbres et dallage entièrement couverts par les tuiles imprimées`, () => {
      const params = normalizeParams({ seed: 'review', symmetric: true, roomCount: 30 });
      const render = normalizeRender({ environment, theme: 'castle' });
      const level = generate(params).levels[0]!;
      const views = tileViews(singleExport(level, params, render, NO_RETOUCHES));
      const geom = buildGeometry(level, undefined, frameMargin(level, render));
      const lay = exteriorLayout(level, geom, environment, new Rng(params.seed).fork('render').fork('exterior'));
      expect(lay.trees.length).toBeGreaterThan(0);
      if (environment === 'grass') expect(lay.trees.some((t) => t.size === 2)).toBe(true);
      const cells = [...lay.paving, ...lay.trees.flatMap((t) => rectCells({ x: t.x, y: t.y, w: t.size, h: t.size }))];
      expect(cells.length).toBeGreaterThan(0);
      for (const c of cells) expect(covered(views, c.x, c.y), `${c.x},${c.y}`).toBe(true);
    });
  }

  test('terre battue : ni arbre ni dallage, mêmes tuiles qu\'avec la seule règle du sol et de la roche', () => {
    const params = normalizeParams({ seed: 'review', symmetric: true, roomCount: 30 });
    const render = normalizeRender({ environment: 'dirt', theme: 'castle' });
    const level = generate(params).levels[0]!;
    const geom = buildGeometry(level, undefined, frameMargin(level, render));
    const lay = exteriorLayout(level, geom, 'dirt', new Rng(params.seed).fork('render').fork('exterior'));
    expect(lay.cells.length).toBeGreaterThan(0);
    expect(lay.trees).toEqual([]);
    expect(lay.paving).toEqual([]);
    const old = tilePages(geom.frame, 'a4', 40, (x, y) =>
      geom.dist(x, y) <= WOVEN_FILL_DISTANCE || (geom.closedPocketSize(x, y) ?? Infinity) <= WOVEN_MAX_POCKET);
    expect(tileViews(singleExport(level, params, render, NO_RETOUCHES))).toEqual(old.tiles.map((t) => t.view));
  });

  test('souterrain : même liste de tuiles qu\'avec la seule règle du sol et de la roche', () => {
    for (let i = 0; i < 10; i++) {
      const params = normalizeParams({ seed: `sous-${i}`, roomCount: 12 });
      const level = generate(params).levels[0]!;
      const geom = buildGeometry(level);
      const old = tilePages(geom.frame, 'a4', 40, (x, y) =>
        geom.dist(x, y) <= WOVEN_FILL_DISTANCE || (geom.closedPocketSize(x, y) ?? Infinity) <= WOVEN_MAX_POCKET);
      expect(tileViews(singleExport(level, params, normalizeRender({}), NO_RETOUCHES))).toEqual(old.tiles.map((s) => s.view));
    }
  });
});
