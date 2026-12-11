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
 * Centres (décalés depuis le bord, en cases) le long d'un côté de n cases : un toutes les 2 cases, à 1 case
 * des murs, groupe centré sur le côté. Côté impair : centres de cases (1,5 ; 3,5…) ; côté pair : le groupe
 * centré tombe sur les joints de cases (6 ⇒ 2 et 4), pour que les piliers restent symétriques dans la salle.
 */
function stations(n: number): number[] {
  const count = Math.floor((n - 1) / 2);
  return Array.from({ length: count }, (_, k) => n / 2 + 2 * k - (count - 1));
}

/** Cases couvertes par un pilier (carré de 0,5 centré en (px, py)) : 1, 2 ou 4 selon qu'il est sur un joint. */
function coveredCells(px: number, py: number): { x: number; y: number }[] {
  const xs = [...new Set([Math.floor(px - HALF), Math.floor(px + HALF)])];
  const ys = [...new Set([Math.floor(py - HALF), Math.floor(py + HALF)])];
  return ys.flatMap((y) => xs.map((x) => ({ x, y })));
}

/** Candidats d'une forme à angles droits : une rangée (petit côté 5 ou 6) ou deux, le long du grand axe. */
function orthogonalCandidates(room: Room): [number, number][] {
  const { x, y, w, h } = shapeBounds(room.shape);
  const long = Math.max(w, h), short = Math.min(w, h);
  // une rangée au milieu du petit côté, ou deux rangées à 1 case des murs
  const rows = short <= 6 ? [short / 2] : [1.5, short - 1.5];
  const along = stations(long);
  const cells = new Set(shapeCells(room.shape).map(pointKey));
  // à 1 case des murs : les 8 voisines de chaque case couverte par le pilier sont dans la salle
  const clear = (px: number, py: number): boolean => coveredCells(px, py).every((c) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!cells.has(pointKey({ x: c.x + dx, y: c.y + dy }))) return false;
    return true;
  });
  const out: [number, number][] = [];
  for (const r of rows) {
    for (const a of along) {
      const [px, py] = w >= h ? [x + a, y + r] : [x + r, y + a];
      if (clear(px, py)) out.push([px, py]);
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
 * Centres des piliers d'une salle (§6), en cases, déterministes et sans aléa. Retirés : les piliers centrés
 * dans la case du cartouche, ceux dont une case couverte est 4-voisine d'une porte, et ceux qui chevaucheraient
 * le cartouche.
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
    if (Math.floor(px) === label.x && Math.floor(py) === label.y) return false;
    // cartouche dessiné (au centre géométrique, donc symétrique) : aucun chevauchement
    if (px + HALF > lr.x && px - HALF < lr.x + lr.w && py + HALF > lr.y && py - HALF < lr.y + lr.h) return false;
    // sur un joint, le pilier couvre plusieurs cases : aucune ne doit être 4-voisine d'une porte
    return coveredCells(px, py).every((c) =>
      !([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => doors.has(pointKey({ x: c.x + dx, y: c.y + dy }))));
  });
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
