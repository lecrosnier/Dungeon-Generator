import { rectCells, type Rect } from '../../core/geometry';
import type { Level } from '../../core/model';
import { f } from '../fmt';
import type { RenderStyle, StylePalette } from '../styles';

/** Cage d'escalier : profondeur d'une marche (en cases), au moins 3 marches. */
const STEP = 0.5;
const MIN_STEPS = 3;
/** Flèche de montée : marge aux bouts, demi-largeur et longueur de la pointe, halo au papier sous le trait. */
const ARROW_END = 0.45;
const ARROW_HEAD_W = 0.28;
const ARROW_HEAD_L = 0.4;
const ARROW_HALO = 0.2;
/** Plan bleu : massif en trait clair hachuré (écart des hachures à 45°, épaisseurs). */
const BLUE_HATCH_GAP = 0.35;
const BLUE_OUTLINE = 0.08;
const BLUE_HATCH = 0.05;

/**
 * Vides dessinés d'un plan symétrique (spec §5.4, §6), après le sol et avant les murs : massif plein (bloc
 * d'encre ; Plan bleu : trait clair hachuré). Un vide `void` ne dessine rien : la roche pleine vient de la
 * géométrie (`buildGeometry`). Page de salle masquée (`floorFilter`) : rien, la page ne montre que le sol de la
 * salle. Chaque vide est un `<g class="feature <kind>" data-rect="x y w h">`. Puis l'escalier de chaque cage
 * (`Room.stairs`, spec §6 bis) : `<g class="stairs" data-room="n" data-rect="x y w h">`, dessiné aussi sur la page
 * de sa salle. Les cages `stairCages` (zones d'un escalier entre niveaux) n'ont pas cet escalier : le leur est
 * dessiné à part (`stairsSvg`).
 */
export function featuresSvg(
  level: Level, palette: StylePalette, style: RenderStyle, floorFilter?: ReadonlySet<string>, stairCages?: ReadonlySet<number>,
): string {
  let out = '';
  if (!floorFilter) {
    for (const { kind, rect } of level.features ?? []) {
      if (kind === 'void') continue;
      out += `<g class="feature ${kind}" data-rect="${rect.x} ${rect.y} ${rect.w} ${rect.h}">${solidSvg(rect, palette, style)}</g>`;
    }
  }
  for (const room of level.rooms) {
    if (!room.stairs || stairCages?.has(room.id)) continue;
    const r = room.shape.rect;
    if (floorFilter && !rectCells(r).every((c) => floorFilter.has(`${c.x},${c.y}`))) continue;
    out += `<g class="stairs" data-room="${room.id}" data-rect="${r.x} ${r.y} ${r.w} ${r.h}">${stairsSvg(r, level.bounds, palette, style)}</g>`;
  }
  return out;
}

function rectAttrs(r: Rect): string {
  return `x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}"`;
}

/**
 * Escalier d'une cage : marches parallèles au petit côté sur toute la salle, flèche de montée au milieu du petit
 * côté, vers le milieu du plan (deux cages en miroir ont des flèches en miroir). Les murs de la salle la ferment.
 */
function stairsSvg(r: Rect, bounds: Rect, palette: StylePalette, style: RenderStyle): string {
  const { ink, paper } = palette;
  const along = r.h >= r.w; // marches empilées le long du grand côté
  const len = along ? r.h : r.w;
  const n = Math.max(MIN_STEPS, Math.round(len / STEP));
  let steps = '';
  for (let k = 1; k < n; k++) {
    const t = (k * len) / n;
    steps += along ? `M${f(r.x)} ${f(r.y + t)}h${f(r.w)}` : `M${f(r.x + t)} ${f(r.y)}v${f(r.h)}`;
  }
  // flèche au milieu du petit côté, vers le milieu du plan (deux cages en miroir ont des flèches en miroir) ;
  // cage centrée : vers le haut ou la gauche
  const mid = along ? r.x + r.w / 2 : r.y + r.h / 2;
  const start = along ? r.y : r.x;
  const center = along ? bounds.y + bounds.h / 2 : bounds.x + bounds.w / 2;
  const up = start + len / 2 >= center;
  const from = up ? start + len - ARROW_END : start + ARROW_END;
  const to = up ? start + ARROW_END : start + len - ARROW_END;
  const base = up ? to + ARROW_HEAD_L : to - ARROW_HEAD_L;
  const shaft = along ? `M${f(mid)} ${f(from)}V${f(base)}` : `M${f(from)} ${f(mid)}H${f(base)}`;
  const head = along
    ? `M${f(mid)} ${f(to)}L${f(mid + ARROW_HEAD_W)} ${f(base)}L${f(mid - ARROW_HEAD_W)} ${f(base)}Z`
    : `M${f(to)} ${f(mid)}L${f(base)} ${f(mid - ARROW_HEAD_W)}L${f(base)} ${f(mid + ARROW_HEAD_W)}Z`;
  const thin = f(style.decorStroke), arrowW = f(style.decorStroke * 1.6);
  // fond au papier : la grille ne traverse pas les marches
  return `<rect ${rectAttrs(r)} fill="${paper}"/><path class="steps" d="${steps}" fill="none" stroke="${ink}" stroke-width="${thin}"/>`
    + `<g class="arrow"><path d="${shaft}${head}" fill="${paper}" stroke="${paper}" stroke-width="${f(ARROW_HALO)}" stroke-linejoin="round"/>`
    + `<path d="${shaft}" fill="none" stroke="${ink}" stroke-width="${arrowW}"/><path d="${head}" fill="${ink}"/></g>`;
}

function solidSvg(r: Rect, palette: StylePalette, style: RenderStyle): string {
  if (style.id !== 'blueprint') return `<rect ${rectAttrs(r)} fill="${palette.ink}"/>`;
  // Plan bleu : un bloc d'encre se perdrait dans le bleu ; trait clair et hachures à 45°
  let d = '';
  for (let c = -r.h + BLUE_HATCH_GAP; c < r.w; c += BLUE_HATCH_GAP) {
    // droite y - y0 = (x - x0) - c, coupée au rectangle
    const u0 = Math.max(0, c), u1 = Math.min(r.w, r.h + c);
    if (u1 - u0 < 0.05) continue;
    d += `M${f(r.x + u0)} ${f(r.y + u0 - c)}L${f(r.x + u1)} ${f(r.y + u1 - c)}`;
  }
  return `<rect ${rectAttrs(r)} fill="none" stroke="${palette.grid}" stroke-width="${f(BLUE_OUTLINE)}"/>`
    + `<path d="${d}" fill="none" stroke="${palette.grid}" stroke-width="${f(BLUE_HATCH)}"/>`;
}
