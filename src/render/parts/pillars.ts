import { pointKey } from '../../core/geometry';
import type { Level, Room } from '../../core/model';
import { canHavePillars } from '../../core/retouches';
import { shapeBounds, shapeCells, shapeLabelCell } from '../../core/shapes';
import type { StylePalette } from '../styles';
import { f } from '../fmt';
import { labelRect } from './labels';

/** Demi-côté d'un pilier (carré de 0,5 case, ou disque de diamètre 0,5). */
const HALF = 0.25;

/**
 * Cases des piliers le long d'un côté de n cases (ruling R7) : parmi les cases 1 à n − 2 (à 1 case des murs),
 * l'ensemble symétrique (i ↔ n − 1 − i) dont les écarts entre voisins valent tous 2 ou 3, avec le plus de
 * piliers. Égalité : l'ensemble lexicographiquement le plus petit (piliers au plus près des murs d'abord).
 * 5 ⇒ 1, 3 ; 6 ⇒ 1, 4 ; 7 ⇒ 1, 3, 5 ; 8 ⇒ 2, 5 ; 9 ⇒ 1, 3, 5, 7 ; 10 ⇒ 1, 3, 6, 8.
 */
export function pillarStations(n: number): number[] {
  // paires symétriques (i, n − 1 − i) de la moitié gauche, plus la case du milieu si n est impair
  const half: number[] = [];
  for (let i = 1; i < (n - 1) / 2; i++) half.push(i);
  const mid = n % 2 === 1 && n >= 3 ? [(n - 1) / 2] : [];
  let best: number[] = [];
  for (let mask = 1; mask < 1 << (half.length + mid.length); mask++) {
    const left = half.filter((_, k) => mask & (1 << k));
    const withMid = mid.length > 0 && mask & (1 << half.length) ? mid : [];
    const set = [...left, ...withMid, ...left.map((i) => n - 1 - i).reverse()];
    if (!set.every((v, k) => k === 0 || v - set[k - 1]! === 2 || v - set[k - 1]! === 3)) continue;
    const k = set.findIndex((v, i) => v !== best[i]);
    if (set.length > best.length || (set.length === best.length && k >= 0 && set[k]! < best[k]!)) best = set;
  }
  return best;
}

/**
 * Candidats d'une forme à angles droits, sur des centres de cases : une rangée au milieu si le petit côté
 * vaut 5, sinon deux rangées à 1 case des murs (aux cases 1 et 4 pour 6 : une rangée unique ne serait pas
 * symétrique) ; le long du grand axe, `pillarStations`.
 */
function orthogonalCandidates(room: Room): [number, number][] {
  const { x, y, w, h } = shapeBounds(room.shape);
  const long = Math.max(w, h), short = Math.min(w, h);
  const rows = short === 5 ? [2] : [1, short - 2];
  const along = pillarStations(long);
  const cells = new Set(shapeCells(room.shape).map(pointKey));
  // à 1 case des murs : les 8 voisines de la case du pilier sont dans la salle
  const clear = (cx: number, cy: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!cells.has(pointKey({ x: cx + dx, y: cy + dy }))) return false;
    return true;
  };
  const out: [number, number][] = [];
  for (const r of rows) {
    for (const a of along) {
      const [i, j] = w >= h ? [a, r] : [r, a];
      if (clear(x + i, y + j)) out.push([x + i + 0.5, y + j + 0.5]);
    }
  }
  return out;
}

/** Candidats d'une salle ronde ou octogonale : cercle à mi-chemin du centre et du mur, 6 (côté ≤ 7) ou 8. */
function ringCandidates(room: Room): [number, number][] {
  const { x, y, w, h } = shapeBounds(room.shape);
  const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 4;
  const n = Math.min(w, h) <= 7 ? 6 : 8;
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    // décalage d'un demi-pas : aucun pilier sur un axe à 8 ; sur l'axe vertical à 6
    const a = ((k + 0.5) * 2 * Math.PI) / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

/**
 * Centres des piliers d'une salle (§6), en cases, déterministes et sans aléa. Retirés : les piliers dont la
 * case est la case du cartouche ou 4-voisine d'une porte, et ceux qui chevaucheraient le cartouche.
 * Vide pour une salle de moins de 5×5.
 */
export function pillarCenters(room: Room, level: Level): [number, number][] {
  if (!canHavePillars(room)) return [];
  const ring = room.shape.kind === 'round' || room.shape.kind === 'octagon';
  const candidates = ring ? ringCandidates(room) : orthogonalCandidates(room);
  const doors = new Set(level.doors.map((d) => pointKey(d.at)));
  const label = shapeLabelCell(room.shape);
  const lr = labelRect(room);
  return candidates.filter(([px, py]) => {
    const c = { x: Math.floor(px), y: Math.floor(py) };
    if (c.x === label.x && c.y === label.y) return false;
    if (px + HALF > lr.x && px - HALF < lr.x + lr.w && py + HALF > lr.y && py - HALF < lr.y + lr.h) return false;
    return !([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => doors.has(pointKey({ x: c.x + dx, y: c.y + dy })));
  });
}

/**
 * Une salle peut-elle recevoir des piliers ? Vrai seulement si sa disposition en donne au moins un (un L à
 * bras étroits, par exemple, n'en a aucun malgré un englobant ≥ 5×5). Sert à l'info-bulle, au clic et à la
 * lecture de `pil`, pour que ce qui est proposé corresponde à ce qui est dessiné.
 */
export function roomHasPillars(room: Room, level: Level): boolean {
  return pillarCenters(room, level).length > 0;
}

/**
 * Piliers des salles données, à l'encre du style : carrés pleins (formes à angles droits) ou disques pleins
 * (rondes, octogonales). `filter` : cases de sol à montrer (page de salle), comme pour le reste du rendu.
 */
export function pillarsSvg(
  level: Level,
  roomIds: readonly number[],
  palette: StylePalette,
  filter?: ReadonlySet<string>,
): string {
  let out = '';
  for (const id of roomIds) {
    const room = level.rooms.find((r) => r.id === id);
    if (!room) continue;
    const disc = room.shape.kind === 'round' || room.shape.kind === 'octagon';
    for (const [px, py] of pillarCenters(room, level)) {
      if (filter && !filter.has(pointKey({ x: Math.floor(px), y: Math.floor(py) }))) continue;
      out += disc
        ? `<circle cx="${f(px)}" cy="${f(py)}" r="${f(HALF)}"/>`
        : `<rect x="${f(px - HALF)}" y="${f(py - HALF)}" width="${f(2 * HALF)}" height="${f(2 * HALF)}"/>`;
    }
  }
  return out ? `<g class="pillars" fill="${palette.ink}">${out}</g>` : '';
}
