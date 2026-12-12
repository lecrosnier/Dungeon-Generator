import { pointKey } from '../../core/geometry';
import type { Level } from '../../core/model';
import { Rng } from '../../core/rng';
import { assignFunctions } from '../../decor/assign';
import { placeDecor, type PlacedProp } from '../../decor/place';
import { getTheme } from '../../decor/themes';
import { waterCells } from '../../decor/water';
import { SYMBOLS } from '../decor/symbols';
import { f } from '../fmt';
import type { RenderGeometry } from '../geometry';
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
 * Objets posés et cases d'eau du niveau, avant dessin. Vides avec Thème = Aucun ou État = Épuré. Le décor se
 * calcule toujours sur le niveau entier, pour qu'une page de salle montre les mêmes objets que le plan ; avec
 * `floorFilter`, seuls les objets entièrement dans les cases filtrées, et l'eau de ces cases, sont gardés.
 */
export function decorLayout(
  level: Level,
  options: RenderOptions,
  seed: string,
  ctx: DecorContext,
): { props: PlacedProp[]; water: Set<string> } {
  if (options.theme === 'none' || options.state === 'bare') return { props: [], water: new Set() };
  const theme = getTheme(options.theme);
  const functions = assignFunctions(level, theme, seed, ctx.functionOverrides);
  const water = waterCells(level, theme, functions, seed);
  // sans filtre, la géométrie du rendu est celle du niveau entier : ses cases partielles servent telles quelles ;
  // avec un filtre, `placeDecor` les recalcule sur le niveau entier
  const partial = ctx.floorFilter ? undefined : new Set(ctx.geom.partialCells.map(pointKey));
  let props = placeDecor(level, theme, functions, ctx.pillars, water, seed, partial);
  const filter = ctx.floorFilter;
  if (!filter) return { props, water };
  props = props.filter((p) => {
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (!filter.has(`${x},${y}`)) return false;
    return true;
  });
  return { props, water: new Set([...water].filter((k) => filter.has(k))) };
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
 * Décor d'un niveau (spec §6.2) : `water` (aplat léger et vaguelettes) et `props` (objets), chacun découpé au
 * sol par le même `clipPath`, défini avec la première des deux chaînes non vides. Les deux sont vides avec
 * Thème = Aucun ou État = Épuré. Tirages : vaguelettes sur `fork('decor').fork('water').fork('wave-<x,y>')`,
 * décalage à main levée des styles encrés sur `fork('decor').fork('room-<id>').fork('ink-<x,y>')` (coin de
 * l'objet) ; aucun flux existant n'est touché, et un filtre ne change le dessin d'aucun objet.
 */
export function decorSvg(
  level: Level,
  options: RenderOptions,
  seed: string,
  ctx: DecorContext & { palette: StylePalette; style: RenderStyle },
): { water: string; props: string } {
  const { props, water } = decorLayout(level, options, seed, ctx);
  if (props.length === 0 && water.size === 0) return { water: '', props: '' };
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
      return SYMBOLS[p.prop]!(p, ink, paper, ctx.style.decorStroke, rng);
    }).join('');
    propsSvg = (waterSvg ? '' : clip) + `<g class="decor" clip-path="url(#decor-clip)">${body}</g>`;
  }
  return { water: waterSvg, props: propsSvg };
}
