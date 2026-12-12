import { pointKey } from '../../core/geometry';
import type { Level } from '../../core/model';
import { Rng } from '../../core/rng';
import { assignFunctions } from '../../decor/assign';
import { placeDecor, type PlacedProp } from '../../decor/place';
import { ruinProps, rubbleProps, webAnchors, type WebAnchor } from '../../decor/states';
import { getTheme } from '../../decor/themes';
import { waterCells } from '../../decor/water';
import { SYMBOLS, webSvg } from '../decor/symbols';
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
 * Objets posés, cases d'eau et ancres de toiles du niveau, avant dessin (spec §6.3). Tout est vide avec
 * Thème = Aucun et État = Classique (aucun tirage), et avec État = Épuré. Sans thème, À l'abandon et Toiles
 * ajoutent leurs gravats ou leurs toiles au plan nu. À l'abandon, les objets du thème sont renversés ou cassés
 * (`ruinProps`), puis les gravats (`prop: 'rubble'`, dans `props`) se posent autour. Le décor se calcule
 * toujours sur le niveau entier, pour qu'une page de salle montre les mêmes objets que le plan ; avec
 * `floorFilter`, seuls les objets entièrement dans les cases filtrées, l'eau et les toiles de ces cases sont
 * gardés.
 */
export function decorLayout(
  level: Level,
  options: RenderOptions,
  seed: string,
  ctx: DecorContext,
): { props: PlacedProp[]; water: Set<string>; webs: WebAnchor[] } {
  const { theme: themeId, state } = options;
  if (state === 'bare' || (themeId === 'none' && state === 'classic')) return { props: [], water: new Set(), webs: [] };
  // sans filtre, la géométrie du rendu est celle du niveau entier : ses cases partielles servent telles quelles ;
  // avec un filtre, on les recalcule sur le niveau entier
  const partial = ctx.floorFilter
    ? new Set(buildGeometry(level).partialCells.map(pointKey))
    : new Set(ctx.geom.partialCells.map(pointKey));
  let props: PlacedProp[] = [];
  let water = new Set<string>();
  if (themeId !== 'none') {
    const theme = getTheme(themeId);
    const functions = assignFunctions(level, theme, seed, ctx.functionOverrides);
    water = waterCells(level, theme, functions, seed);
    props = placeDecor(level, theme, functions, ctx.pillars, water, seed, partial);
  }
  if (state === 'ruined') {
    props = ruinProps(props, seed);
    const occupied = new Set<string>();
    for (const p of props) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) occupied.add(`${x},${y}`);
    props = [...props, ...rubbleProps(level, occupied, seed, { pillarRooms: ctx.pillars, water, partial })];
  }
  let webs = state === 'webs' ? webAnchors(level, seed, partial) : [];
  const filter = ctx.floorFilter;
  if (!filter) return { props, water, webs };
  props = props.filter((p) => {
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (!filter.has(`${x},${y}`)) return false;
    return true;
  });
  webs = webs.filter((w) => filter.has(`${w.x},${w.y}`));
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
 * Décor d'un niveau (spec §6.2, §6.3) : `water` (aplat léger et vaguelettes) et `props` (objets et gravats,
 * les renversés tournés de `tilt` autour de leur centre, puis toiles `<g class="webs">`), chacun découpé au
 * sol par le même `clipPath`, défini avec la première des deux chaînes non vides. Les deux sont vides avec
 * Thème = Aucun et État = Classique, ou État = Épuré. Tirages : vaguelettes sur
 * `fork('decor').fork('water').fork('wave-<x,y>')`, décalage à main levée des styles encrés sur
 * `fork('decor').fork('room-<id>').fork('ink-<x,y>')` (coin de l'objet) et
 * `fork('decor').fork('webs').fork('ink-<x,y,angle>')` ; aucun flux existant n'est touché, et un filtre ne
 * change le dessin d'aucun objet.
 */
export function decorSvg(
  level: Level,
  options: RenderOptions,
  seed: string,
  ctx: DecorContext & { palette: StylePalette; style: RenderStyle },
): { water: string; props: string } {
  const { props, water, webs } = decorLayout(level, options, seed, ctx);
  if (props.length === 0 && water.size === 0 && webs.length === 0) return { water: '', props: '' };
  const { ink, paper } = ctx.palette;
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
      + `<path d="${d}" fill="none" stroke="${ink}" stroke-opacity="${WAVE_OPACITY}" stroke-width="0.035" stroke-linecap="round"/>`
      + '</g>';
  }

  let propsSvg = '';
  if (props.length > 0) {
    const inked = ctx.style.wall.jitter > 0;
    const decor = new Rng(seed).fork('decor');
    const body = props.map((p) => {
      const rng = inked ? decor.fork(`room-${p.roomId}`).fork(`ink-${p.x},${p.y}`) : null;
      const svg = SYMBOLS[p.prop]!(p, ink, paper, ctx.style.decorStroke, rng);
      return p.tilt ? `<g transform="rotate(${p.tilt} ${f(p.x + p.w / 2)} ${f(p.y + p.h / 2)})">${svg}</g>` : svg;
    }).join('');
    propsSvg = `<g class="decor" clip-path="url(#decor-clip)">${body}</g>`;
  }
  if (webs.length > 0) {
    const inked = ctx.style.wall.jitter > 0;
    const rng = new Rng(seed).fork('decor').fork('webs');
    const body = webs.map((w) => webSvg(w, ink, ctx.style.decorStroke, inked ? rng.fork(`ink-${w.x},${w.y},${w.corner}`) : null)).join('');
    propsSvg += `<g class="webs" clip-path="url(#decor-clip)">${body}</g>`;
  }
  if (propsSvg && !waterSvg) propsSvg = clip + propsSvg;
  return { water: waterSvg, props: propsSvg };
}
