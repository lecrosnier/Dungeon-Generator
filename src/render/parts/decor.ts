import { pointKey } from '../../core/geometry';
import type { Level } from '../../core/model';
import { Rng } from '../../core/rng';
import { assignFunctions } from '../../decor/assign';
import { placeDecor, type PlacedProp } from '../../decor/place';
import { applyStateEffects } from '../../decor/stateEffects';
import { rubbleProps } from '../../decor/states';
import { getTheme } from '../../decor/themes';
import type { Theme } from '../../decor/types';
import { waterCells } from '../../decor/water';
import { filterWebs, webLayout, type WebLayout } from '../../decor/webs';
import { SYMBOLS } from '../decor/symbols';
import { websSvg } from '../decor/webs';
import { f } from '../fmt';
import { buildGeometry, type RenderGeometry } from '../geometry';
import type { RenderOptions } from '../options';
import type { RenderStyle, StylePalette } from '../styles';

export interface DecorContext {
  /** Salles à piliers (retouches) : les objets évitent leurs cases. */
  pillars: readonly number[];
  /** Fonctions imposées par le MJ (salle ⇒ fonction). */
  functionOverrides: ReadonlyMap<number, string>;
  /** Géométrie du rendu (filtrée par `floorFilter`) : découpe du décor et de l'eau au sol. */
  geom: RenderGeometry;
  /** Cases de sol à montrer (page de salle) : seuls leurs objets et leur eau sont dessinés. */
  floorFilter?: ReadonlySet<string>;
}

/** Opacité de l'aplat d'eau et de ses vaguelettes (à l'encre du style : gris, ou bleu en Plan bleu). */
const WATER_FILL = 0.14;
const WAVE_OPACITY = 0.5;
/** Débord des cases d'eau, pour qu'aucun joint ne se voie entre deux cases (la découpe au sol le retire). */
const BLEED = 0.03;

/**
 * Objets posés, cases d'eau et toiles du niveau, avant dessin (spec lieux et états §11 point 7). Tout est vide avec
 * Thème = Aucun et État = En activité, Inondé ou Occupé (aucun tirage), et avec Décor décoché (sauf l'eau du lieu).
 * Sans thème, À l'abandon et Toiles ajoutent leurs gravats ou leurs toiles au plan nu. Les objets du thème sont
 * posés avec les modificateurs de l'état (`placeDecor`), puis subissent ses effets (`applyStateEffects` : tri,
 * renversés et cassés, variantes, gravats autour des objets restants à l'abandon, repli des petites salles). Le
 * décor se calcule toujours sur le niveau entier, pour qu'une page de salle montre les mêmes objets que le plan ;
 * avec `floorFilter`, seuls les objets entièrement dans les cases filtrées, l'eau de ces cases et leurs toiles
 * (`filterWebs`) sont gardés. `webs` est null hors de l'état Toiles.
 */
export function decorLayout(
  level: Level,
  options: RenderOptions,
  seed: string,
  ctx: DecorContext,
): { props: PlacedProp[]; water: Set<string>; webs: WebLayout | null } {
  const { theme: themeId, decor } = options;
  // décor décoché : aucun objet, aucune toile, aucun effet d'état ; l'eau propre au lieu est gardée
  const state = decor ? options.state : 'active';
  if (themeId === 'none' && (state === 'active' || state === 'flooded' || state === 'occupied')) return { props: [], water: new Set(), webs: null };
  // sans filtre, la géométrie du rendu est celle du niveau entier : ses cases partielles servent telles quelles ;
  // avec un filtre, on les recalcule sur le niveau entier
  const partial = ctx.floorFilter
    ? new Set(buildGeometry(level).partialCells.map(pointKey))
    : new Set(ctx.geom.partialCells.map(pointKey));
  let props: PlacedProp[] = [];
  let water = new Set<string>();
  let theme: Theme | null = null;
  let functions: ReadonlyMap<number, string> = new Map();
  if (themeId !== 'none') {
    theme = getTheme(themeId);
    functions = assignFunctions(level, theme, seed, ctx.functionOverrides);
    water = waterCells(level, theme, functions, seed);
    // pose avec les modificateurs de l'état (stocks pleins, rangées en désordre, mobilier contre les murs)
    if (decor) props = placeDecor(level, theme, functions, ctx.pillars, water, seed, partial, state);
  }
  // gravats de l'état À l'abandon : autour des objets restants
  const rubble = (ps: PlacedProp[]): PlacedProp[] => {
    const occupied = new Set<string>();
    for (const p of ps) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) occupied.add(`${x},${y}`);
    return [...ps, ...rubbleProps(level, occupied, seed, { pillarRooms: ctx.pillars, water, partial })];
  };
  if (props.length > 0 || state === 'ruined') {
    props = applyStateEffects(props, state, seed, { level, theme, functions, pillarRooms: ctx.pillars, water, partial },
      state === 'ruined' ? rubble : undefined);
  }
  let webs = state === 'webs' ? webLayout(level, seed, partial) : null;
  const filter = ctx.floorFilter;
  if (!filter) return { props, water, webs };
  props = props.filter((p) => {
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (!filter.has(`${x},${y}`)) return false;
    return true;
  });
  if (webs) webs = filterWebs(webs, filter);
  return { props, water: new Set([...water].filter((k) => filter.has(k))), webs };
}

/** Vaguelettes d'une case : deux « ~ » décalés, tirés sur un sous-flux propre à la case. */
function wavesD(rng: Rng, x: number, y: number): string {
  let d = '';
  for (let i = 0; i < 2; i++) {
    const wx = x + 0.12 + rng.next() * 0.36, wy = y + 0.28 + i * 0.44 + (rng.next() - 0.5) * 0.08;
    d += `M${f(wx)} ${f(wy)}q0.09 -0.09 0.18 0t0.18 0`;
  }
  return d;
}

/**
 * Décor d'un niveau (spec §6.2 à §6.4) : `water` (aplat léger et vaguelettes) et `props` — toiles
 * `<g class="webs">` (nappes, orbe du repaire, cocons), puis objets et gravats `<g class="decor">` (les renversés
 * tournés de `tilt` autour de leur centre) : les toiles passent sous les objets. Chacun est découpé au sol par
 * le même `clipPath`, défini avec la première des deux chaînes non vides. Les deux sont vides avec
 * Thème = Aucun et État = En activité, ou Décor décoché. Tirages : vaguelettes sur
 * `fork('decor').fork('water').fork('wave-<x,y>')`, décalage à main levée des styles encrés sur
 * `fork('decor').fork('room-<id>').fork('ink-<x,y>')` (coin de l'objet), toiles sur `fork('decor').fork('webs')`
 * (`webLayout`) ; aucun flux existant n'est touché, et un filtre ne change le dessin d'aucun objet ni d'aucune
 * toile.
 */
export function decorSvg(
  level: Level,
  options: RenderOptions,
  seed: string,
  ctx: DecorContext & { palette: StylePalette; style: RenderStyle },
): { water: string; props: string } {
  const { props, water, webs } = decorLayout(level, options, seed, ctx);
  const { ink, paper } = ctx.palette;
  const websBody = webs ? websSvg(webs, ink, paper, ctx.style.decorStroke) : '';
  if (props.length === 0 && water.size === 0 && !websBody) return { water: '', props: '' };
  const clip = `<clipPath id="decor-clip"><path d="${ctx.geom.floorD}"/></clipPath>`;

  let waterSvg = '';
  if (water.size > 0) {
    const waves = new Rng(seed).fork('decor').fork('water');
    let cells = '', d = '';
    for (const k of [...water].sort()) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      cells += `M${f(x - BLEED)} ${f(y - BLEED)}h${f(1 + 2 * BLEED)}v${f(1 + 2 * BLEED)}h${f(-1 - 2 * BLEED)}Z`;
      d += wavesD(waves.fork(`wave-${k}`), x, y);
    }
    waterSvg = `${clip}<g class="water" clip-path="url(#decor-clip)">`
      + `<path d="${cells}" fill="${ink}" fill-opacity="${WATER_FILL}"/>`
      + `<path d="${d}" fill="none" stroke="${ink}" stroke-opacity="${WAVE_OPACITY}" stroke-width="0.04" stroke-linecap="round"/>`
      + '</g>';
  }

  let propsSvg = websBody ? `<g class="webs" clip-path="url(#decor-clip)">${websBody}</g>` : '';
  if (props.length > 0) {
    const inked = ctx.style.wall.jitter > 0;
    const decor = new Rng(seed).fork('decor');
    const body = props.map((p) => {
      const rng = inked ? decor.fork(`room-${p.roomId}`).fork(`ink-${p.x},${p.y}`) : null;
      const svg = SYMBOLS[p.prop]!(p, ink, paper, ctx.style.decorStroke, rng);
      return p.tilt ? `<g transform="rotate(${p.tilt} ${f(p.x + p.w / 2)} ${f(p.y + p.h / 2)})">${svg}</g>` : svg;
    }).join('');
    propsSvg += `<g class="decor" clip-path="url(#decor-clip)">${body}</g>`;
  }
  if (propsSvg && !waterSvg) propsSvg = clip + propsSvg;
  return { water: waterSvg, props: propsSvg };
}
