import { pointKey, type Rect } from '../../core/geometry';
import type { Level } from '../../core/model';
import { Rng } from '../../core/rng';
import type { RoomFunction } from '../../decor/types';
import { assignFunctions } from '../../decor/assign';
import { floodCells, floodLevels } from '../../decor/flood';
import { barricadeMarks, torchMarks, type Mark } from '../../decor/marks';
import { placeDecor, touchedCells, type PlacedProp } from '../../decor/place';
import { applyStateEffects, crackLayout, layRails, rockfallLayout, type Crack, type Rail, type Rockfall } from '../../decor/stateEffects';
import { rubbleProps } from '../../decor/states';
import { getTheme } from '../../decor/themes';
import type { Theme } from '../../decor/types';
import { waterCells } from '../../decor/water';
import { filterWebs, webLayout, type WebLayout } from '../../decor/webs';
import { floodSvg, halfSubmerged, submergedColors, wavesD } from '../decor/flood';
import { crackSvg, MARKS, railSvg, rockfallSvg, REVEALED_RACK, SYMBOLS } from '../decor/symbols';
import { websSvg } from '../decor/webs';
import { f } from '../fmt';
import { buildGeometry, type RenderGeometry } from '../geometry';
import type { RenderOptions } from '../options';
import type { RenderStyle, StylePalette } from '../styles';

export interface DecorContext {
  revealSecrets?: boolean;
  /** Mobilier fixe issu de l'implantation d'une réserve. */
  fixedProps?: ReadonlyMap<number, PlacedProp>;
  extraFunction?: RoomFunction;
  publicProps?: readonly PlacedProp[];
  annexRooms?: ReadonlySet<number>;
  /** Salles à piliers (retouches) : les objets évitent leurs cases. */
  pillars: readonly number[];
  /** Fonctions imposées par le MJ (salle ⇒ fonction). */
  functionOverrides: ReadonlyMap<number, string>;
  /** Géométrie du rendu (filtrée par `floorFilter`) : découpe du décor et de l'eau au sol. */
  geom: RenderGeometry;
  /** Cases de sol à montrer (page de salle) : seuls leurs objets et leur eau sont dessinés. */
  floorFilter?: ReadonlySet<string>;
  /** Escaliers du niveau (spec multi-niveaux §6.2, §7) ; absent : décor d'un niveau seul, inchangé. */
  stairs?: StairDecor;
}

/** Ce que les escaliers d'un niveau changent au décor. */
export interface StairDecor {
  /** Cases interdites aux objets et aux rails : zones d'escalier, leurs abords, numéros déplacés. */
  keepFree: ReadonlySet<string>;
  /** Cases des zones d'escalier : ni torche ni barricade. */
  zones: ReadonlySet<string>;
  /** Salles qui ouvrent sur un escalier descendant : fonction préférée du lieu (`assignFunctions`). */
  downRooms: readonly number[];
}

/** Opacité de l'aplat d'eau et de ses vaguelettes (à l'encre du style : gris, ou bleu en Plan bleu). */
const WATER_FILL = 0.14;
const WAVE_OPACITY = 0.5;
/** Débord des cases d'eau, pour qu'aucun joint ne se voie entre deux cases (la découpe au sol le retire). */
const BLEED = 0.03;

/** Décor d'un niveau avant dessin : objets, eau, toiles et ajouts des états. */
export interface DecorLayout {
  props: PlacedProp[];
  water: Set<string>;
  /** Toiles (état Toiles d'araignées), null sinon. */
  webs: WebLayout | null;
  /** Fissures et éboulis (À l'abandon). */
  cracks: Crack[];
  rockfall: Rockfall | null;
  /** Rails des wagonnets (Mine, En activité). */
  rails: Rail[];
  /** Torches murales (En activité, avec un thème) et barricades (Occupé). */
  marks: Mark[];
  /** Eau de l'état Inondé : palier (1 flaques, 2 peu profonde, 3 noyé) des cases mouillées, hors eau du lieu. */
  flood: Map<string, 1 | 2 | 3>;
  /**
   * Cartouches des numéros déplacés par les travées d'une grande bibliothèque (`placeDecor`), sur le niveau entier
   * (même avec un filtre) ; vide sinon.
   */
  labels: Map<number, Rect>;
}

/**
 * Objets posés, cases d'eau, toiles et ajouts des états du niveau, avant dessin (spec lieux et états §7 et §11
 * point 7). Tout est vide avec Thème = Aucun et État = En activité, et avec Décor décoché (sauf l'eau du lieu).
 * Sans thème, À l'abandon, Toiles, Inondé et Occupé ajoutent leurs gravats, fissures et éboulis, leurs toiles, leur
 * eau, ou leurs camps, butin, os et barricades au plan nu. Les objets du thème sont posés avec les modificateurs de
 * l'état (`placeDecor`), puis subissent ses effets (`applyStateEffects` : tri, renversés et cassés, variantes,
 * gravats autour des objets restants à l'abandon, camps, butin et os, braseros en activité, débris flottants et
 * objets immergés en inondé, repli des petites salles). L'eau de l'état Inondé (`floodLevels`, `floodCells`) se
 * calcule après la pose, qui l'ignore, sans recouvrir l'eau du lieu. Viennent ensuite les rails des wagonnets de la
 * mine et les marques (torches murales en activité, hors des rails ; barricades en Occupé), qui évitent les objets.
 * Le décor se calcule toujours sur le niveau entier, pour qu'une page de salle montre les mêmes objets que le plan ;
 * avec `floorFilter`, seuls sont gardés les objets et les rails entièrement dans les cases filtrées, l'eau (du lieu
 * et de l'état), les fissures et les marques de ces cases, l'éboulis s'il y est en entier, et leurs toiles
 * (`filterWebs`).
 */
export function decorLayout(
  level: Level,
  options: RenderOptions,
  seed: string,
  ctx: DecorContext,
): DecorLayout {
  const { theme: themeId, decor } = options;
  // décor décoché : aucun objet, aucune toile, aucun effet d'état ; l'eau propre au lieu est gardée
  const state = decor ? options.state : 'active';
  const empty: DecorLayout = { props: [], water: new Set(), webs: null, cracks: [], rockfall: null, rails: [], marks: [], flood: new Map(), labels: new Map() };
  if (themeId === 'none' && state === 'active') return empty;
  // sans filtre, la géométrie du rendu est celle du niveau entier : ses cases partielles servent telles quelles ;
  // avec un filtre, on les recalcule sur le niveau entier
  const partial = ctx.floorFilter
    ? new Set(buildGeometry(level).partialCells.map(pointKey))
    : new Set(ctx.geom.partialCells.map(pointKey));
  const webs = state === 'webs' ? webLayout(level, seed, partial) : null;
  if (webs && ctx.fixedProps?.size) {
    const occupied = new Set([...ctx.fixedProps.values()].flatMap(r => touchedCells(r).map(pointKey)));
    const clear = (c: { x: number; y: number }) => !occupied.has(pointKey({ x: Math.floor(c.x), y: Math.floor(c.y) }));
    if (webs.lair) webs.lair.cocoons = webs.lair.cocoons.filter(clear);
    for (const sheet of webs.sheets) sheet.cocoons = sheet.cocoons.filter(clear);
  }
  const cocoons = webs && new Set([
    ...(webs.lair?.cocoons ?? []), ...webs.sheets.flatMap((sheet) => sheet.cocoons),
  ].map(c => pointKey({ x: Math.floor(c.x), y: Math.floor(c.y) })));
  let keepFree = ctx.stairs?.keepFree;
  const labels = new Map<number, Rect>();
  const aisles = new Set<string>();
  let props: PlacedProp[] = [];
  let water = new Set<string>();
  let theme: Theme | null = null;
  let functions: ReadonlyMap<number, string> = new Map();
  if (themeId !== 'none') {
    const baseTheme = getTheme(themeId);
    theme = ctx.extraFunction ? { ...baseTheme, functions: [...baseTheme.functions, ctx.extraFunction] } : baseTheme;
    functions = assignFunctions(level, theme, seed, ctx.functionOverrides, ctx.stairs?.downRooms);
    water = waterCells(level, theme, functions, seed, partial, ctx.pillars);
    // pose avec les modificateurs de l'état (stocks pleins, rangées en désordre, mobilier contre les murs)
    if (decor) props = placeDecor(level, theme, functions, ctx.pillars, water, seed, partial, state, keepFree, labels, cocoons ?? undefined, aisles, ctx.fixedProps);
  }
  // numéros déplacés par les travées d'une grande bibliothèque : laissés libres par la suite du décor
  if (labels.size > 0 || aisles.size > 0) {
    const kept = new Set([...(keepFree ?? []), ...aisles]);
    for (const r of labels.values()) for (const c of touchedCells(r)) kept.add(pointKey(c));
    keepFree = kept;
  }
  // gravats de l'état À l'abandon : autour des objets restants
  const rubble = (ps: PlacedProp[]): PlacedProp[] => {
    const occupied = new Set<string>();
    for (const p of ps) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) occupied.add(`${x},${y}`);
    const banks = new Set(theme?.functions.filter(fn => fn.water === 'dock' || fn.water === 'bath').map(fn => fn.id));
    const dryAccessRooms = new Set([...functions].filter(([, fn]) => banks.has(fn)).map(([id]) => id));
    return [...ps, ...rubbleProps(level, occupied, seed, { pillarRooms: ctx.pillars, water, partial, keepFree, props: ps, dryAccessRooms })];
  };
  // eau de l'état Inondé : calculée après la pose, qui l'ignore (spec §11 point 4)
  const flood = state === 'flooded' ? floodLevels(level) : undefined;
  if (props.length > 0 || state === 'ruined' || state === 'occupied') {
    props = applyStateEffects(props, state, seed, { level, theme, functions, pillarRooms: ctx.pillars, water, partial, flood, keepFree, cocoons: cocoons ?? undefined },
      state === 'ruined' ? rubble : undefined);
  }
  if (ctx.publicProps && ctx.annexRooms) {
    const annexRooms = ctx.annexRooms;
    props = [
      ...ctx.publicProps.map(p => {
        const rack = ctx.fixedProps?.get(p.roomId);
        return p.prop === 'false-rack' && rack ? { ...p, ...rack } : p;
      }),
      ...props.filter(p => annexRooms.has(p.roomId)),
    ];
  }
  const out: DecorLayout = { ...empty, props, water, labels, webs };
  if (flood) out.flood = floodCells(level, flood, water);
  if (state === 'ruined') {
    out.cracks = crackLayout(level, seed, partial, labels);
    out.rockfall = rockfallLayout(level, seed);
  }
  if ((state === 'active' || state === 'blockade') && decor && theme) {
    if (state === 'active' && themeId === 'mine') ({ props: out.props, rails: out.rails } = layRails(level, out.props, partial, keepFree, ctx.pillars));
    out.marks = torchMarks(level, out.props, seed, partial, out.rails, water);
  }
  if (state === 'occupied') out.marks = barricadeMarks(level, out.props, seed, partial);
  const zones = ctx.stairs?.zones;
  if (zones) out.marks = out.marks.filter((m) => !zones.has(pointKey(m.at)));
  const filter = ctx.floorFilter;
  if (!filter) return out;
  const inside = (cells: readonly { x: number; y: number }[]) => cells.every((c) => filter.has(pointKey(c)));
  return {
    props: out.props.filter((p) => {
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (!filter.has(`${x},${y}`)) return false;
      return true;
    }),
    water: new Set([...water].filter((k) => filter.has(k))),
    webs: out.webs ? filterWebs(out.webs, filter) : null,
    cracks: out.cracks.filter((c) => filter.has(`${c.x},${c.y}`)),
    rockfall: out.rockfall && inside(out.rockfall.cells) ? out.rockfall : null,
    rails: out.rails.filter((r) => inside(r.cells)),
    marks: out.marks.filter((m) => filter.has(pointKey(m.at))),
    flood: new Map([...out.flood].filter(([k]) => filter.has(k))),
    labels,
  };
}

/**
 * Décor d'un niveau (spec §6.2 à §6.4, spec lieux et états §8), en deux chaînes. `water`, sous les objets : aplat
 * léger et vaguelettes de l'eau du lieu, eau de l'état Inondé `<g class="flood">` (`floodSvg`), fissures
 * `<g class="cracks">` et rails `<g class="rails">`. `props` : toiles `<g class="webs">` (nappes, orbe du repaire,
 * cocons), objets et gravats `<g class="decor">` (les renversés tournés de `tilt` autour de leur centre ; les objets
 * sous l'eau pâlis, ceux à demi immergés redessinés pâlis sous leur ligne de flottaison, découpés par un
 * `clipPath` `decor-sub-<n>`), éboulis `<g class="rockfall">`, puis marques `<g class="marks">` (torches
 * murales, barricades), sous les murs qui en cachent la base. Chacun est découpé au sol par le même `clipPath`,
 * défini avec la première des deux chaînes non vides. Les deux sont vides avec Thème = Aucun et État = En activité,
 * ou Décor décoché. Tirages : vaguelettes sur `fork('decor').fork('water').fork('wave-<x,y>')`, décalage à main
 * levée des styles encrés sur `fork('decor').fork('room-<id>').fork('ink-<x,y>')` (coin de l'objet), et sur
 * `fork('decor').fork('ink')` pour les rails, l'éboulis et les marques (`rail-<x,y>`, `rockfall`,
 * `<genre>-<x,y>`) ; l'éboulis tire ses pierres sur `fork('decor').fork('state').fork('rockfall').fork('stones')`.
 * Toiles sur `fork('decor').fork('webs')` (`webLayout`), eau de l'état sur `fork('decor').fork('state').fork('flood')`
 * (flaques, vaguelettes) ; aucun flux existant n'est touché, et un filtre ne change
 * le dessin d'aucun objet, d'aucune marque ni d'aucune toile.
 */
export function decorSvg(
  level: Level,
  options: RenderOptions,
  seed: string,
  ctx: DecorContext & { palette: StylePalette; style: RenderStyle },
): { water: string; props: string; labels: Map<number, Rect> } {
  const { props, water, webs, cracks, rockfall, rails, marks, flood, labels } = decorLayout(level, options, seed, ctx);
  const { ink, paper } = ctx.palette;
  const stroke = ctx.style.decorStroke;
  const websBody = webs ? websSvg(webs, ink, paper, stroke) : '';
  if (props.length === 0 && water.size === 0 && flood.size === 0 && !websBody && cracks.length === 0 && !rockfall
    && rails.length === 0 && marks.length === 0) {
    return { water: '', props: '', labels };
  }
  const clip = `<clipPath id="decor-clip"><path d="${ctx.geom.floorD}"/></clipPath>`;
  const inked = ctx.style.wall.jitter > 0;
  const inkRng = new Rng(seed).fork('decor').fork('ink');
  const pen = (tag: string): Rng | null => (inked ? inkRng.fork(tag) : null);

  let under = '';
  if (water.size > 0) {
    const waves = new Rng(seed).fork('decor').fork('water');
    let cells = '', d = '';
    for (const k of [...water].sort()) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      cells += `M${f(x - BLEED)} ${f(y - BLEED)}h${f(1 + 2 * BLEED)}v${f(1 + 2 * BLEED)}h${f(-1 - 2 * BLEED)}Z`;
      d += wavesD(waves.fork(`wave-${k}`), x, y, 2);
    }
    under += '<g class="water" clip-path="url(#decor-clip)">'
      + `<path d="${cells}" fill="${ink}" fill-opacity="${WATER_FILL}"/>`
      + `<path d="${d}" fill="none" stroke="${ink}" stroke-opacity="${WAVE_OPACITY}" stroke-width="0.04" stroke-linecap="round"/>`
      + '</g>';
  }
  if (flood.size > 0) {
    const body = floodSvg(flood, (x, y) => ctx.geom.isFloor(x, y), ink, seed);
    if (body) under += `<g class="flood" clip-path="url(#decor-clip)">${body}</g>`;
  }
  if (cracks.length > 0) under += `<g class="cracks" clip-path="url(#decor-clip)">${crackSvg(cracks, ink, stroke)}</g>`;
  if (rails.length > 0) {
    const body = rails.map((r) => railSvg(r, ink, paper, stroke, pen(`rail-${r.cells[0]!.x},${r.cells[0]!.y}`))).join('');
    under += `<g class="rails" clip-path="url(#decor-clip)">${body}</g>`;
  }

  let over = websBody ? `<g class="webs" clip-path="url(#decor-clip)">${websBody}</g>` : '';
  if (props.length > 0) {
    const decor = new Rng(seed).fork('decor');
    let sub = 0;
    const body = props.map((p) => {
      // même décalage à main levée pour chaque dessin de l'objet
      const rng = () => (inked ? decor.fork(`room-${p.roomId}`).fork(`ink-${p.x},${p.y}`) : null);
      const draw = (c: { ink: string; paper: string }) => {
        const symbol = ctx.revealSecrets && p.prop === 'false-rack' ? REVEALED_RACK : SYMBOLS[p.prop]!;
        const svg = symbol(p, c.ink, c.paper, stroke, rng());
        return p.tilt ? `<g transform="rotate(${p.tilt} ${f(p.x + p.w / 2)} ${f(p.y + p.h / 2)})">${svg}</g>` : svg;
      };
      if (p.submerged === 'full') return draw(submergedColors(ink, paper, 'full'));
      if (p.submerged !== 'half') return draw({ ink, paper });
      // à demi immergé : la moitié sous la ligne de flottaison est redessinée pâlie
      const { areaD, waterlineD } = halfSubmerged(p);
      const id = `decor-sub-${sub++}`;
      return draw({ ink, paper }) + `<clipPath id="${id}"><path d="${areaD}"/></clipPath>`
        + `<g clip-path="url(#${id})">${draw(submergedColors(ink, paper, 'half'))}</g>`
        + `<path class="waterline" d="${waterlineD}" fill="none" stroke="${ink}" stroke-opacity="0.7" stroke-width="${f(stroke * 0.8)}" stroke-linecap="round"/>`;
    }).join('');
    over += `<g class="decor" clip-path="url(#decor-clip)">${body}</g>`;
  }
  if (rockfall) {
    const stones = new Rng(seed).fork('decor').fork('state').fork('rockfall').fork('stones');
    over += `<g class="rockfall" clip-path="url(#decor-clip)">${rockfallSvg(rockfall, ink, paper, stroke, stones, pen('rockfall'))}</g>`;
  }
  if (marks.length > 0) {
    const body = marks.map((m) => MARKS[m.kind](m, ink, paper, stroke, pen(`${m.kind}-${m.at.x},${m.at.y}`))).join('');
    over += `<g class="marks" clip-path="url(#decor-clip)">${body}</g>`;
  }
  return under ? { water: clip + under, props: over, labels } : { water: '', props: clip + over, labels };
}
