import type { Rect } from '../core/geometry';
import type { Level } from '../core/model';
import { applyDoorRetouches, type Retouches } from '../core/retouches';
import { Rng } from '../core/rng';
import { LABEL_FONT_FAMILY, LABEL_FONT_TTF_BASE64 } from './fontData';
import { f } from './fmt';
import { buildGeometry } from './geometry';
import type { RenderOptions } from './options';
import { barricadesSvg } from './parts/barricade';
import { doorsSvg } from './parts/doors';
import { floorPathD } from './parts/floor';
import { gridSvg } from './parts/grid';
import { roomZonesSvg } from './parts/hits';
import { labelsSvg } from './parts/labels';
import { pillarsSvg } from './parts/pillars';
import { wallsPath } from './parts/walls';
import { zoneBoundariesSvg } from './parts/zoneBounds';
import { getStyle, type StyleContext } from './styles';

export interface RenderRequest {
  view?: Rect;
  floorFilter?: ReadonlySet<string>;
  pxPerCell?: number;
  embedFont?: boolean;
  /** Retouches du MJ (piliers, types de portes), appliquées par-dessus le plan ; aucune par défaut. */
  retouches?: Retouches;
  /**
   * Aperçu seulement (faux par défaut ; les exports ne le passent jamais) : zones de clic des salles taillées
   * (`data-room`), portes retouchables cliquables (`data-door`, emplacements de passage vides compris) et
   * info-bulles.
   */
  interactive?: boolean;
}

const DEFAULT_PX_PER_CELL = 26;

/**
 * Rendu SVG d'un niveau. Tout le cadre est dessiné ; `view` ne change que le viewBox,
 * de sorte qu'une page recadrée montre exactement les mêmes traits que le plan entier.
 * Les retouches (`req.retouches`) changent le type des portes retouchées et ajoutent les piliers, après le sol,
 * la grille et les débris, avant les murs ; elles ne consomment aucun tirage.
 */
export function renderLevel(source: Level, seed: string, options: RenderOptions, req: RenderRequest = {}): string {
  const level = req.retouches ? applyDoorRetouches(source, req.retouches) : source;
  const geom = buildGeometry(level, req.floorFilter);
  const style = getStyle(options.style);
  const base = new Rng(seed).fork('render');
  const ctx: StyleContext = { level, geom, options, seed, rng: base.fork('layers') };
  const { palette } = style;
  const fr = geom.frame;
  const view = req.view ?? fr;
  const px = req.pxPerCell ?? DEFAULT_PX_PER_CELL;

  const font = req.embedFont
    ? `<style>@font-face{font-family:'${LABEL_FONT_FAMILY}';font-weight:800;src:url(data:font/ttf;base64,${LABEL_FONT_TTF_BASE64}) format('truetype');}</style>`
    : '';
  const parts = [
    font,
    `<rect class="paper" x="${fr.x}" y="${fr.y}" width="${fr.w}" height="${fr.h}" fill="${palette.paper}"/>`,
    style.layers(ctx),
    `<path class="floor" d="${floorPathD(geom)}" fill="${palette.paper}"/>`,
    gridSvg(geom, options, palette.grid),
    options.zoneBounds === 'marked'
      ? zoneBoundariesSvg(level, geom, palette.ink, req.floorFilter, true)
      : zoneBoundariesSvg(level, geom, palette.grid, req.floorFilter),
    style.overlay?.(ctx) ?? '',
    req.retouches ? pillarsSvg(level, req.retouches.pillars, palette, req.floorFilter) : '',
    // planches des passages sous les murs, qui en cachent les bouts (3b §7.2)
    barricadesSvg(level, palette, req.floorFilter, style.wall),
    wallsPath(geom, base.fork('walls'), { ...style.wall, color: palette.ink }),
    req.interactive ? roomZonesSvg(level, req.retouches?.pillars ?? []) : '',
    doorsSvg(level, palette, req.floorFilter, style.wall, req.interactive),
    labelsSvg(level, palette, req.floorFilter),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(view.x)} ${f(view.y)} ${f(view.w)} ${f(view.h)}" width="${f(view.w * px)}" height="${f(view.h * px)}">`
    + parts.filter(Boolean).join('\n') + '</svg>';
}
