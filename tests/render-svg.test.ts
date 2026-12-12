import { expect, test } from 'vitest';
import { generate } from '../src/gen/generate';
import { normalizeParams } from '../src/core/params';
import { buildGeometry } from '../src/render/geometry';
import { DEFAULT_RENDER, normalizeRender } from '../src/render/options';
import { renderLevel } from '../src/render/svg';
import { getStyle } from '../src/render/styles';
import { LABEL_FONT_FAMILY, LABEL_FONT_TTF_BASE64 } from '../src/render/fontData';
import { pointKey } from '../src/core/geometry';
import type { Level } from '../src/core/model';
import { roomNames } from '../src/export/legend';
import { functionName, getTheme } from '../src/decor/themes';

const level = generate(normalizeParams({ seed: 'r', roomCount: 10 })).levels[0]!;

test.each(['plain', 'blueprint'] as const)('%s : SVG bien formé, viewBox = frame, un cartouche par salle', (style) => {
  const svg = renderLevel(level, 'r', normalizeRender({ style }));
  const f = buildGeometry(level).frame;
  expect(svg).toContain(`viewBox="${f.x} ${f.y} ${f.w} ${f.h}"`);
  expect(svg.startsWith('<svg')).toBe(true);
  expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
  expect(svg.match(/class="label"/g)).toHaveLength(10);
  // emplacements de passage vides (3b) : rien n'est dessiné
  expect(svg.match(/class="door( door-outside)?"/g)).toHaveLength(level.doors.filter((d) => d.kind !== 'none').length);
  expect(svg.match(/class="door door-outside"/g)).toHaveLength(level.doors.filter((d) => d.outside).length);
});

test('width/height = viewBox × pxPerCell (26 par défaut)', () => {
  const f = buildGeometry(level).frame;
  expect(renderLevel(level, 'r', DEFAULT_RENDER)).toContain(`width="${f.w * 26}" height="${f.h * 26}"`);
  expect(renderLevel(level, 'r', DEFAULT_RENDER, { pxPerCell: 10 })).toContain(`width="${f.w * 10}" height="${f.h * 10}"`);
});

test('déterminisme', () => {
  const o = normalizeRender({ style: 'plain' });
  expect(renderLevel(level, 'r', o)).toBe(renderLevel(level, 'r', o));
  expect(renderLevel(level, 'r', DEFAULT_RENDER)).toBe(renderLevel(level, 'r', DEFAULT_RENDER));
});

test('view : même dessin, seul le viewBox change', () => {
  const full = renderLevel(level, 'r', normalizeRender({ style: 'plain' }));
  const part = renderLevel(level, 'r', normalizeRender({ style: 'plain' }), { view: { x: 3, y: 3, w: 7, h: 11 } });
  expect(part).toContain('viewBox="3 3 7 11"');
  expect(part.replace(/<svg[^>]*>/, '')).toBe(full.replace(/<svg[^>]*>/, ''));
});

test('embedFont : @font-face présent seulement si demandé', () => {
  const o = normalizeRender({ style: 'plain' });
  expect(renderLevel(level, 'r', o)).not.toContain('@font-face');
  const svg = renderLevel(level, 'r', o, { embedFont: true });
  expect(svg).toContain('@font-face');
  expect(svg).toContain(LABEL_FONT_FAMILY);
  expect(svg).toContain(LABEL_FONT_TTF_BASE64);
  expect(svg).toContain("format('truetype')");
});

test('grille none : aucun élément class="grid"', () => {
  expect(renderLevel(level, 'r', normalizeRender({ style: 'plain', grid: 'none' }))).not.toContain('class="grid"');
  expect(renderLevel(level, 'r', normalizeRender({ style: 'plain', grid: 'square' }))).toContain('class="grid"');
  expect(renderLevel(level, 'r', normalizeRender({ style: 'plain', grid: 'hex' }))).toContain('class="grid"');
});

test('tracé de grille : pointillés ou tirets', () => {
  const dots = renderLevel(level, 'r', normalizeRender({ style: 'plain', gridLine: 'dots' }));
  const dashes = renderLevel(level, 'r', normalizeRender({ style: 'plain', gridLine: 'dashes' }));
  expect(dots).toContain('stroke-dasharray="0.01 0.2"');
  expect(dashes).toContain('stroke-dasharray="0.35 0.15"');
});

test('nombres à 2 décimales au plus', () => {
  for (const style of ['plain', 'blueprint'] as const)
    for (const grid of ['square', 'hex'] as const)
      expect(renderLevel(level, 'r', normalizeRender({ style, grid }))).not.toMatch(/\d\.\d{3,}/);
});

test('roche grisée : #c9c9c9 sur Sobre seulement si l’option est active, jamais sur Plan bleu', () => {
  expect(renderLevel(level, 'r', normalizeRender({ style: 'plain', rockTone: false }))).not.toContain('#c9c9c9');
  expect(renderLevel(level, 'r', normalizeRender({ style: 'plain', rockTone: true }))).toContain('#c9c9c9');
  expect(renderLevel(level, 'r', normalizeRender({ style: 'blueprint', rockTone: true }))).not.toContain('#c9c9c9');
});

test('Plan bleu : fond bleu, murs plus soutenus que le fond', () => {
  const b = getStyle('blueprint').palette;
  expect(b.rock).toBe('#3d6fb6');
  expect(b.ink).not.toBe(b.rock);
  expect(renderLevel(level, 'r', normalizeRender({ style: 'blueprint' }))).toContain(b.rock);
});

test('floorFilter : portes et cartouches limités au filtre', () => {
  const room = level.rooms[0]!;
  const filter = new Set<string>();
  const { x, y, w, h } = room.shape.rect;
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) filter.add(pointKey({ x: i, y: j }));
  const svg = renderLevel(level, 'r', normalizeRender({ style: 'plain' }), { floorFilter: filter });
  expect(svg.match(/class="label"/g)).toHaveLength(1);
  expect(svg.match(/class="door/g) ?? []).toHaveLength(0);
});

test('porte extérieure : flèche présente', () => {
  const svg = renderLevel(level, 'r', normalizeRender({ style: 'plain' }));
  const m = svg.match(/<g class="door door-outside"[\s\S]*?<\/g><\/g>/);
  expect(m?.[0]).toContain('class="entry-arrow"');
});

test('60 salles, Sobre : rendu rapide', () => {
  const big = generate(normalizeParams({ seed: 'perf', roomCount: 60 })).levels[0]!;
  const t = performance.now();
  renderLevel(big, 'perf', normalizeRender({ style: 'plain' }));
  expect(performance.now() - t).toBeLessThan(1000);
});

test('types de portes : symboles distincts, horizontaux et verticaux, sans texte', () => {
  const kinds = ['normal', 'locked', 'secret', 'portcullis', 'arch'] as const;
  // une salle 12×4, une porte de chaque type au nord (h) et à l'est (v)
  const lv: Level = {
    index: 0,
    bounds: { x: 0, y: 0, w: 30, h: 20 },
    rooms: [{ id: 1, shape: { kind: 'rect', rect: { x: 2, y: 3, w: 11, h: 11 } }, role: 'entrance', depth: 0 }],
    corridors: [],
    doors: kinds.flatMap((kind, i) => [
      { id: 2 * i + 1, at: { x: 3 + 2 * i, y: 2 }, orientation: 'h' as const, kind },
      { id: 2 * i + 2, at: { x: 13, y: 4 + 2 * i }, orientation: 'v' as const, kind },
    ]),
    connections: [],
  };
  for (const style of ['ink-woven', 'ink-chaotic', 'plain', 'blueprint'] as const) {
    const svg = renderLevel(lv, 'k', normalizeRender({ style }));
    const { ink, paper } = getStyle(style).palette;
    const group = (kind: string) => svg.match(new RegExp(`<g class="${kind === 'normal' ? 'door' : `door door-${kind}`}"[^>]*>.*?</g></g>`, 'g')) ?? [];
    for (const kind of kinds) expect(group(kind)).toHaveLength(2);
    const leaf = `fill="${paper}" stroke="${ink}"`;
    expect(group('normal')[0]).toContain(leaf);
    expect(group('locked')[0]).toContain(leaf);
    expect(group('locked')[0]).toContain('class="keyhole"');
    for (const kind of ['portcullis', 'arch', 'secret']) expect(group(kind)[0]).not.toContain(leaf);
    expect(group('portcullis')[0]).toContain('class="bars"');
    expect(group('secret')[0]).toContain('class="secret-s"');
    // le « S » est un tracé : aucun texte ni police requis
    expect(group('secret').join('')).not.toContain('<text');
    // la serrure reste droite (hors du groupe tourné des portes verticales) ; le « S » tourne avec le mur (R5)
    expect(group('locked')[1]).toMatch(/<g transform="rotate\(90 0\.5 0\.5\)">.*<\/g><g class="keyhole"/);
    expect(group('secret')[1]).toMatch(/<g transform="rotate\(90 0\.5 0\.5\)"><g class="secret-s(-halo)?"/);
    expect(group('secret')[0]).not.toContain('rotate(');
    expect(svg.replace(/stroke-width="[^"]*"/g, '').match(/\d\.\d{3,}/g)).toBeNull();
  }
});

test('interactive : une zone data-room par salle, un data-door par porte intérieure, info-bulles ; rien sinon', () => {
  const o = normalizeRender({ style: 'plain' });
  const plain = renderLevel(level, 'r', o);
  expect(plain).not.toContain('data-');
  expect(plain).not.toContain('<title>');
  expect(renderLevel(level, 'r', o, { interactive: false })).toBe(plain);
  const svg = renderLevel(level, 'r', o, { interactive: true });
  const roomIds = [...svg.matchAll(/data-room="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  expect(roomIds).toEqual(level.rooms.map((r) => r.id).sort((a, b) => a - b));
  const doorIds = [...svg.matchAll(/data-door="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  // portes intérieures et emplacements de passage vides (3b §7.4)
  expect(doorIds).toEqual(level.doors.filter((d) => !d.outside).map((d) => d.id).sort((a, b) => a - b));
  // la porte extérieure n'est pas cliquable
  expect(svg).toMatch(/<g class="door door-outside" transform="[^"]*">/);
  expect(svg).toContain('<title>Porte : normale</title>');
  expect(svg).toMatch(/<title>(Ajouter des piliers|Salle trop petite pour des piliers)<\/title>/);
  expect(svg).not.toMatch(/\d\.\d{3,}/);
  expect(renderLevel(level, 'r', o, { interactive: true })).toBe(svg);
});

test('interactive : info-bulle de salle selon les piliers, et type retouché dans celle de la porte', () => {
  const big = level.rooms.find((r) => r.shape.rect.w >= 5 && r.shape.rect.h >= 5)!;
  const small = level.rooms.find((r) => r.shape.rect.w < 5 || r.shape.rect.h < 5)!;
  const door = level.doors.find((d) => !d.outside)!;
  const retouches = { pillars: [big.id], doors: new Map([[door.id, 'portcullis' as const]]), functions: new Map() };
  const svg = renderLevel(level, 'r', normalizeRender({ style: 'plain' }), { interactive: true, retouches });
  const zone = (id: number) => new RegExp(`data-room="${id}"[^>]*><title>([^<]*)</title>`).exec(svg)?.[1];
  expect(zone(big.id)).toBe('Retirer les piliers');
  expect(zone(small.id)).toBe('Salle trop petite pour des piliers');
  expect(new RegExp(`data-door="${door.id}"[^>]*>.*?<title>([^<]*)</title>`).exec(svg)?.[1]).toBe('Porte : herse');
});

test('interactive : data-door sur les emplacements vides, absent sans interactive', () => {
  const slots = level.doors.filter((d) => d.passage && d.kind === 'none' && !d.outside);
  expect(slots.length).toBeGreaterThan(0);
  const o = normalizeRender({});
  const plain = renderLevel(level, 'r', o);
  const svg = renderLevel(level, 'r', o, { interactive: true });
  for (const d of slots) {
    expect(plain).not.toContain(`data-door="${d.id}"`);
    // zone transparente seule, aucun trait de porte, info-bulle « Ajouter une porte »
    const size = d.orientation === 'h' ? `width="${d.passage!.width}" height="1"` : `width="1" height="${d.passage!.width}"`;
    expect(svg).toContain(`<g class="door door-none" data-door="${d.id}" transform="translate(${d.at.x} ${d.at.y})">`
      + `<rect ${size} fill="transparent"/><title>Ajouter une porte</title></g>`);
  }
});

test('interactive avec thème : un data-label-room par salle, info-bulle nommée, après les zones de piliers', () => {
  const o = normalizeRender({ style: 'plain', theme: 'dwarf' });
  const svg = renderLevel(level, 'r', o, { interactive: true });
  const ids = [...svg.matchAll(/data-label-room="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  expect(ids).toEqual(level.rooms.map((r) => r.id).sort((a, b) => a - b));
  const names = roomNames(level, 'r', 'dwarf', { pillars: [], doors: new Map(), functions: new Map() });
  for (const r of level.rooms) {
    expect(svg).toMatch(new RegExp(`data-label-room="${r.id}"[^>]*><title>${r.id}\\. ${names.get(r.id)} — cliquer pour changer</title>`));
    // info-bulle de piliers préfixée par le nom
    expect(new RegExp(`data-room="${r.id}"[^>]*><title>([^<]*)</title>`).exec(svg)?.[1]?.startsWith(`${r.id}. ${names.get(r.id)} — `)).toBe(true);
  }
  // le clic sur le numéro l'emporte : zones des cartouches après celles des salles
  expect(svg.indexOf('data-label-room')).toBeGreaterThan(svg.lastIndexOf('data-room='));
  // une retouche de fonction change le nom
  const r1 = level.rooms[0]!;
  const other = [...new Set(getTheme('dwarf').functions.map((x) => x.id))].find((id) => functionName('dwarf', id) !== names.get(r1.id))!;
  const svg2 = renderLevel(level, 'r', o, { interactive: true, retouches: { pillars: [], doors: new Map(), functions: new Map([[r1.id, other]]) } });
  expect(svg2).toContain(`<title>${r1.id}. ${functionName('dwarf', other)} — cliquer pour changer</title>`);
  expect(svg2).not.toMatch(/\d\.\d{3,}/);
});

test('sans thème ou en export : aucun data-label-room', () => {
  expect(renderLevel(level, 'r', normalizeRender({ style: 'plain' }), { interactive: true })).not.toContain('data-label-room');
  const themed = normalizeRender({ style: 'plain', theme: 'crypt' });
  const exp = renderLevel(level, 'r', themed);
  expect(exp).not.toContain('data-label-room');
  expect(exp).not.toContain('<title>');
});

test('grottes : zone du numéro sans zone de piliers', () => {
  const caves = generate(normalizeParams({ seed: 'g', roomCount: 8, roomShapes: 'caves' })).levels[0]!;
  const svg = renderLevel(caves, 'g', normalizeRender({ theme: 'dragon' }), { interactive: true });
  const ids = [...svg.matchAll(/data-label-room="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  expect(ids).toEqual(caves.rooms.map((r) => r.id).sort((a, b) => a - b));
  expect(svg).not.toMatch(/data-room="/);
});
