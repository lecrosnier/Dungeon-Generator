import { expect, test } from 'vitest';
import type { Door, DoorKind, GenerationParams, Level } from '../src/core/model';
import { normalizeDoorMix, normalizeParams } from '../src/core/params';
import { generate } from '../src/gen/generate';
import { normalizeRender } from '../src/render/options';
import { renderLevel } from '../src/render/svg';

const gen = (o: Partial<GenerationParams>) => generate(normalizeParams({ seed: 'portes', roomCount: 40, ...o }));
/** Portes intérieures de salle (les emplacements de passage, 3b, n'entrent pas dans `doorMix`). */
const interior = (lv: Level) => lv.doors.filter((d) => !d.outside && !d.passage);
const roomDoors = (lv: Level) => lv.doors.filter((d) => !d.passage);
const count = (lv: Level, kind: DoorKind) => lv.doors.filter((d) => d.kind === kind).length;
const mix = (locked = 0, secret = 0, portcullis = 0, arch = 0) => ({ locked, secret, portcullis, arch });

test('0 % partout : plan identique au plan par défaut, toutes les portes normales', () => {
  for (const seed of ['a', 'b', 'grand']) {
    const a = generate(normalizeParams({ seed, roomCount: 30 }));
    const b = generate(normalizeParams({ seed, roomCount: 30, doorMix: mix() }));
    expect(b.levels).toEqual(a.levels);
    expect(b.warnings).toEqual(a.warnings);
    expect(roomDoors(b.levels[0]!).every((d) => d.kind === 'normal')).toBe(true);
  }
});

test('mix 25/0/0/0 sur 40 salles : round(25 % des portes intérieures) verrouillées', () => {
  for (const seed of ['a', 'b', 'c']) {
    const lv = gen({ seed, doorMix: mix(25) }).levels[0]!;
    expect(count(lv, 'locked')).toBe(Math.round(0.25 * interior(lv).length));
    expect(count(lv, 'locked') + count(lv, 'normal')).toBe(roomDoors(lv).length);
  }
});

test('chaque type reçoit son nombre ; porte extérieure toujours normale', () => {
  const lv = gen({ loopRate: 0.5, doorMix: mix(10, 5, 20, 30) }).levels[0]!;
  const n = interior(lv).length;
  expect(count(lv, 'locked')).toBe(Math.round(0.1 * n));
  expect(count(lv, 'secret')).toBe(Math.round(0.05 * n));
  expect(count(lv, 'portcullis')).toBe(Math.round(0.2 * n));
  expect(count(lv, 'arch')).toBe(Math.round(0.3 * n));
  const all = gen({ doorMix: mix(0, 0, 0, 100) }).levels[0]!;
  expect(all.doors.filter((d) => d.outside).map((d) => d.kind)).toEqual(['normal']);
  expect(count(all, 'arch')).toBe(interior(all).length);
});

test('secrètes seulement sur des boucles', () => {
  for (const seed of ['a', 'b', 'c', 'd']) {
    const lv = gen({ seed, loopRate: 0.3, doorMix: mix(0, 30) }).levels[0]!;
    const loopDoors = new Set<number>();
    for (const c of lv.connections) {
      if (!c.isLoop) continue;
      if (c.via.kind === 'direct') loopDoors.add(c.via.door);
      else if (c.via.kind === 'corridor') c.via.doors.forEach((id) => loopDoors.add(id));
    }
    const secrets = lv.doors.filter((d) => d.kind === 'secret');
    expect(secrets.length).toBeGreaterThan(0);
    for (const d of secrets) expect(loopDoors.has(d.id)).toBe(true);
  }
});

test('loops=0&ds=50 : aucune secrète, avertissement secret-short', () => {
  const d = gen({ loopRate: 0, doorMix: mix(0, 50) });
  const lv = d.levels[0]!;
  expect(count(lv, 'secret')).toBe(0);
  expect(d.warnings).toContainEqual({ code: 'secret-short', placed: 0, requested: Math.round(0.5 * interior(lv).length) });
});

test('changer le mix ne change ni salles, ni couloirs, ni identifiants de portes', () => {
  const strip = (lv: Level) => ({ ...lv, doors: lv.doors.map(({ kind: _k, ...rest }) => rest) });
  const a = gen({ loopRate: 0.3 }).levels[0]!;
  for (const m of [mix(25), mix(10, 10, 10, 10), mix(0, 0, 0, 100)]) {
    expect(strip(gen({ loopRate: 0.3, doorMix: m }).levels[0]!)).toEqual(strip(a));
  }
});

test('dl=80&ds=80 ⇒ somme ≤ 100 ; dl=-3 ou abc ⇒ 0', () => {
  const m = normalizeDoorMix({ locked: 80, secret: 80, portcullis: 0, arch: 0 });
  expect(m.locked + m.secret + m.portcullis + m.arch).toBeLessThanOrEqual(100);
  expect(m).toEqual({ locked: 50, secret: 50, portcullis: 0, arch: 0 });
  expect(normalizeDoorMix({ locked: 70, secret: 20, portcullis: 20, arch: 0 })).toEqual({ locked: 63, secret: 18, portcullis: 18, arch: 0 });
  expect(normalizeDoorMix({ locked: -3, secret: Number.NaN, portcullis: 12.6, arch: 200 })).toEqual({ locked: 0, secret: 0, portcullis: 11, arch: 88 });
  expect(normalizeDoorMix(undefined)).toEqual(mix());
  expect(normalizeDoorMix({ locked: 'abc' as never })).toEqual(mix());
});

test('symboles : une classe door-<kind> par porte selon son type', () => {
  const lv = gen({ roomCount: 20, loopRate: 0.5, doorMix: mix(20, 10, 20, 20) }).levels[0]!;
  for (const style of ['ink-woven', 'plain', 'blueprint'] as const) {
    const svg = renderLevel(lv, 'portes', normalizeRender({ style }));
    for (const kind of ['locked', 'secret', 'portcullis', 'arch'] as const) {
      expect(count(lv, kind)).toBeGreaterThan(0);
      expect(svg.match(new RegExp(`class="door door-${kind}"`, 'g'))).toHaveLength(count(lv, kind));
    }
    expect(svg.match(/class="door"/g)).toHaveLength(lv.doors.filter((d) => d.kind === 'normal' && !d.outside).length);
    expect(svg.match(/class="door door-outside"/g)).toHaveLength(1);
  }
});

/** Contenu du premier groupe `door door-<kind>` du SVG. */
function doorGroup(svg: string, kind: DoorKind): string {
  const start = svg.indexOf(`class="door door-${kind}"`);
  expect(start).toBeGreaterThan(-1);
  const end = svg.indexOf('<g class="door', start + 10);
  return svg.slice(start, end === -1 ? undefined : end);
}

test('murs fins (Sobre, Plan bleu) : secrète = mur continu par-dessus le halo du S, arche à montants épais', () => {
  const lv = gen({ roomCount: 20, loopRate: 0.5, doorMix: mix(0, 20, 0, 20) }).levels[0]!;
  for (const style of ['plain', 'blueprint'] as const) {
    const svg = renderLevel(lv, 'portes', normalizeRender({ style }));
    const s = doorGroup(svg, 'secret');
    const halo = s.indexOf('class="secret-s-halo"');
    const wallBand = s.indexOf('<rect x="0" y="0.43" width="1" height="0.15"');
    const ink = s.indexOf('class="secret-s"');
    // ordre : halo du S, puis mur (jamais entamé par le halo), puis trait du S
    expect(halo).toBeGreaterThan(-1);
    expect(wallBand).toBeGreaterThan(halo);
    expect(ink).toBeGreaterThan(wallBand);
    // halo réduit à 0,18 en murs fins
    expect(s.slice(halo, wallBand)).toContain('stroke-width="0.18"');
    const posts = [...doorGroup(svg, 'arch').matchAll(/<rect [^>]*width="([\d.]+)" height="([\d.]+)"/g)];
    expect(posts).toHaveLength(2);
    for (const [, w, h] of posts) {
      expect(Number(w)).toBeGreaterThanOrEqual(0.2);
      expect(Number(h)).toBeGreaterThanOrEqual(0.7);
    }
  }
});

/** Groupes `door…` du SVG, dans l'ordre de `level.doors`. */
function doorGroups(svg: string): string[] {
  return svg.split('<g class="door').slice(1);
}

const S_D = 'M0.66 0.3C0.6 0.2 0.35 0.2 0.35 0.36C0.35 0.52 0.65 0.47 0.65 0.64C0.65 0.81 0.39 0.81 0.33 0.7';
const ROT = '<g transform="rotate(90 0.5 0.5)">';

test('styles encre : arche inchangée, secrète inchangée en mur horizontal, S tourné de 90° en mur vertical', () => {
  const lv = gen({ roomCount: 20, loopRate: 0.5, doorMix: mix(0, 20, 0, 20) }).levels[0]!;
  const svg = renderLevel(lv, 'portes', normalizeRender({ style: 'ink-woven' }));
  expect(doorGroup(svg, 'arch')).toContain('<rect x="0" y="0.25" width="0.34" height="0.5" fill="#000000"/>');
  const sGroup = `<g class="secret-s" fill="none" stroke-linecap="round"><path d="${S_D}" stroke="#ffffff" stroke-width="0.22"/>`
    + `<path d="${S_D}" stroke="#000000" stroke-width="0.1"/></g>`;
  const band = (rot: string) => `<g${rot}><rect x="0" y="0.35" width="1" height="0.3" fill="#000000"/></g>`;
  const groups = doorGroups(svg);
  const secrets = lv.doors.map((d, i) => ({ d, g: groups[i]! })).filter(({ d }) => d.kind === 'secret' && !d.outside);
  expect(secrets.some(({ d }) => d.orientation === 'h')).toBe(true);
  expect(secrets.some(({ d }) => d.orientation === 'v')).toBe(true);
  for (const { d, g } of secrets) {
    expect(g).not.toContain('secret-s-halo');
    if (d.orientation === 'h') expect(g).toContain(band('') + sGroup);
    else expect(g).toContain(band(' transform="rotate(90 0.5 0.5)"') + ROT + sGroup + '</g>');
  }
});

test('murs fins : en mur vertical, halo et trait du S tournés de 90°, en mur horizontal non', () => {
  const lv = gen({ roomCount: 20, loopRate: 0.5, doorMix: mix(0, 20, 0, 20) }).levels[0]!;
  for (const style of ['plain', 'blueprint'] as const) {
    const groups = doorGroups(renderLevel(lv, 'portes', normalizeRender({ style })));
    lv.doors.forEach((d, i) => {
      if (d.kind !== 'secret' || d.outside) return;
      const g = groups[i]!;
      const turned = ROT + '<g class="secret-s-halo"';
      const turnedInk = ROT + '<g class="secret-s"';
      expect(g.includes(turned)).toBe(d.orientation === 'v');
      expect(g.includes(turnedInk)).toBe(d.orientation === 'v');
    });
  }
});

/** Niveau dont la porte `id` reçoit le type `kind` (comme une retouche). */
const withKind = (lv: Level, id: number, kind: DoorKind): Level =>
  ({ ...lv, doors: lv.doors.map((d) => (d.id === id ? { ...d, kind } : d)) });
const passageSlots = (lv: Level) => lv.doors.filter((d) => d.passage && !d.outside);
/** Premier niveau Grottes avec un emplacement de largeur 2. */
function caveWithWide(): { lv: Level; seed: string; wide: Door; narrow: Door } {
  for (let i = 0; i < 50; i++) {
    const seed = `passage${i}`;
    const lv = generate(normalizeParams({ seed, roomShapes: 'caves', roomCount: 14 })).levels[0]!;
    const wide = passageSlots(lv).find((d) => d.passage!.width === 2);
    const narrow = passageSlots(lv).find((d) => d.passage!.width === 1);
    if (wide && narrow) return { lv, seed, wide, narrow };
  }
  throw new Error('aucun emplacement de largeur 2');
}

test('kind none : aucun élément dessiné ; barricade : planches sur toute la largeur', () => {
  // emplacements vides (défaut) : ni porte ni planches, dans un plan classique comme dans les grottes
  const rect = gen({ roomCount: 20 }).levels[0]!;
  expect(passageSlots(rect).length).toBeGreaterThan(0);
  const { lv, seed, wide, narrow } = caveWithWide();
  for (const [level, s] of [[rect, 'portes'], [lv, seed]] as const) {
    const svg = renderLevel(level, s, normalizeRender({}));
    for (const d of passageSlots(level)) expect(svg).not.toContain(`data-door="${d.id}"`);
    expect(svg).not.toContain('class="barricade"');
    // seules les portes de salle et la porte extérieure (flèche d'entrée) ont un groupe
    expect(svg.match(/<g class="door/g)).toHaveLength(level.doors.filter((d) => !d.passage || d.outside).length);
    // aperçu : une zone de clic vide par emplacement, sans trait ni planches
    const live = renderLevel(level, s, normalizeRender({}), { interactive: true });
    expect(live).not.toContain('class="barricade"');
    expect(live.match(/<g class="door door-none" data-door="\d+" transform="[^"]*"><rect [^>]*\/><title>Ajouter une porte<\/title><\/g>/g))
      .toHaveLength(passageSlots(level).filter((d) => !d.outside).length);
  }
  // barricade seule : planches sur toutes les cases, aucune porte (ni montants ni battant)
  for (const d of [wide, narrow]) {
    const svg = renderLevel(withKind(lv, d.id, 'barricade'), seed, normalizeRender({}), { interactive: true });
    const group = svg.slice(svg.indexOf(`data-door="${d.id}"`), svg.indexOf('</g>', svg.indexOf(`data-door="${d.id}"`)));
    expect(svg).toContain(`<g class="door door-barricade" data-door="${d.id}"`);
    expect(group).not.toContain('0.82');
    // zone de clic sur tout le passage
    const zone = d.orientation === 'h' ? `width="${d.passage!.width}" height="1"` : `width="1" height="${d.passage!.width}"`;
    expect(group).toContain(`<rect ${zone} fill="transparent"/>`);
    const bars = [...svg.matchAll(/<g class="barricade" data-cells="(\d+)" transform="translate\((-?\d+) (-?\d+)\)/g)];
    expect(bars.map((m) => [Number(m[1]), Number(m[2]), Number(m[3])])).toEqual([[d.passage!.width, d.at.x, d.at.y]]);
  }
  // largeur 1 : la porte seule, sans planches
  const one = renderLevel(withKind(lv, narrow.id, 'portcullis'), seed, normalizeRender({}));
  expect(one).toContain('class="door door-portcullis"');
  expect(one).not.toContain('class="barricade"');
});

test('modes de grotte : entrée ouverte par défaut (flèche seule), dessinée selon son type une fois retouchée', () => {
  const { lv, seed } = caveWithWide();
  const out = lv.doors.find((d) => d.outside)!;
  expect(out.kind).toBe('none');
  const groupOf = (svg: string) => svg.slice(svg.indexOf('class="door door-outside"'), svg.indexOf('</g></g>', svg.indexOf('class="door door-outside"')));
  const open = groupOf(renderLevel(lv, seed, normalizeRender({})));
  expect(open).toContain('entry-arrow');
  expect(open).not.toContain('<rect x="0.02"');
  const closed = groupOf(renderLevel(withKind(lv, out.id, 'normal'), seed, normalizeRender({})));
  expect(closed).toContain('entry-arrow');
  expect(closed).toContain('<rect x="0.02"');
});

test.each(['ink-woven', 'ink-chaotic', 'plain', 'blueprint'] as const)('%s : porte de passage et barricade présentes, déterministes', (style) => {
  const { lv, seed, wide, narrow } = caveWithWide();
  const level = withKind(withKind(lv, wide.id, 'normal'), narrow.id, 'barricade');
  const o = normalizeRender({ style });
  const svg = renderLevel(level, seed, o);
  expect(renderLevel(level, seed, o)).toBe(svg);
  // barricade seule : aucun groupe de porte vide hors aperçu, groupe cliquable dans l'aperçu
  expect(svg).not.toContain('class="door door-barricade"');
  expect(renderLevel(level, seed, o, { interactive: true })).toContain('class="door door-barricade"');
  // porte normale de largeur 2 : la porte, plus une barricade d'une case ; barricade seule d'une case
  expect(svg.match(/<g class="barricade"/g)).toHaveLength(2);
  for (const m of svg.matchAll(/<g class="barricade"[^>]*>(.*?)<\/g>/g)) {
    expect(m[1]).toMatch(/<path /);
    for (const n of m[0].matchAll(/ d="([^"]*)"/g)) expect(n[1]).not.toMatch(/\d\.\d{3,}/);
  }
  // les planches ne sont pas dessinées comme le mur (contour encré de planches, pas un aplat de mur)
  const wallW = svg.match(/class="walls"[^>]* stroke-width="([\d.]+)"/)![1];
  const plankG = svg.match(/<g class="barricade"[^>]*>/)![0];
  expect(plankG).not.toContain(`stroke-width="${wallW}"`);
});
