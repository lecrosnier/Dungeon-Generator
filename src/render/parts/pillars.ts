import { pointKey } from '../../core/geometry';
import type { Level, Room } from '../../core/model';
import { canHavePillars } from '../../core/retouches';
import { shapeBounds, shapeCells, shapeLabelCell } from '../../core/shapes';
import type { StylePalette } from '../styles';
import { f } from '../fmt';
import { labelRect } from './labels';

/** Demi-côté d'un pilier (carré de 0,5 case, ou disque de diamètre 0,5). */
const HALF = 0.25;

/** Positions le long d'un côté de n cases : une case sur 2, à 1 case des murs (1, 3, 5… ≤ n − 2). */
function stations(n: number): number[] {
  const out: number[] = [];
  for (let i = 1; i <= n - 2; i += 2) out.push(i);
  return out;
}

/** Candidats d'une forme à angles droits : une rangée (petit côté 5 ou 6) ou deux, le long du grand axe. */
function orthogonalCandidates(room: Room): [number, number][] {
  const { x, y, w, h } = shapeBounds(room.shape);
  const long = Math.max(w, h), short = Math.min(w, h);
  const rows = short <= 6 ? [Math.floor((short - 1) / 2)] : [1, short - 2];
  const along = stations(long);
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
