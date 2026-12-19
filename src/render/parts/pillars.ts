import { pointKey } from '../../core/geometry';
import type { Rect } from '../../core/geometry';
import type { Level, Room, RoomShape } from '../../core/model';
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

/** Partie rectangulaire d'une forme ; `outer` : côté du mur extérieur quand la partie est une bande de L. */
interface Part {
  rect: Rect;
  outer?: 'start' | 'end';
}

/**
 * Parties rectangulaires d'une forme à angles droits, sur lesquelles on pose les piliers : l'englobant pour un
 * rectangle ; pour un L, ses deux bandes pleines (toute la largeur hors des rangées de l'encoche, toute la
 * hauteur hors de ses colonnes) ; pour une croix, sa barre horizontale et sa barre verticale.
 */
function orthogonalParts(shape: RoomShape): Part[] {
  const { x, y, w, h } = shapeBounds(shape);
  switch (shape.kind) {
    case 'ell': {
      const n = shape.notch;
      const top = n.y === y, left = n.x === x;
      return [
        { rect: { x, y: top ? y + n.h : y, w, h: h - n.h }, outer: top ? 'end' : 'start' },
        { rect: { x: left ? x + n.w : x, y, w: w - n.w, h }, outer: left ? 'end' : 'start' },
      ];
    }
    case 'cross': {
      const { w: a, h: b } = shape.notch;
      return [
        { rect: { x, y: y + b, w, h: h - 2 * b } },
        { rect: { x: x + a, y, w: w - 2 * a, h } },
      ];
    }
    default:
      return [{ rect: { x, y, w, h } }];
  }
}

/** La forme est-elle symétrique selon une diagonale (L ou croix carrés, encoches carrées) ? */
function diagonalSymmetric(shape: RoomShape): boolean {
  const { w, h } = shapeBounds(shape);
  if (w !== h) return false;
  if (shape.kind === 'ell' || shape.kind === 'cross') return shape.notch.w === shape.notch.h;
  return false;
}

/**
 * Grille d'une partie rectangulaire, sur des centres de cases : une rangée au milieu si le petit côté vaut 5
 * (ou 3), sinon deux rangées à 1 case des murs (aux cases 1 et 4 pour 6 : une rangée unique ne serait pas
 * symétrique) ; le long du grand axe, `pillarStations`. Bande de L de 4 cases d'épaisseur : une seule rangée,
 * à 1 case du mur extérieur (deux rangées y seraient collées) ; une barre de croix de 4 garde ses deux rangées
 * collées, seule disposition symétrique. Gardées : les cases à 1 case des murs de la salle.
 */
function partCandidates({ rect, outer }: Part, clear: (cx: number, cy: number) => boolean): [number, number][] {
  const { x, y, w, h } = rect;
  const long = Math.max(w, h), short = Math.min(w, h);
  const rows =
    short === 5 ? [2]
    : short === 4 && outer ? [outer === 'end' ? 2 : 1]
    : [...new Set([1, short - 2])];
  const along = pillarStations(long);
  const out: [number, number][] = [];
  for (const r of rows) {
    for (const a of along) {
      const [i, j] = w >= h ? [a, r] : [r, a];
      if (clear(x + i, y + j)) out.push([x + i + 0.5, y + j + 0.5]);
    }
  }
  return out;
}

/**
 * Candidats d'une forme à angles droits : la grille de chaque partie rectangulaire (`orthogonalParts`), la
 * partie qui en donne le plus d'abord (puis la plus grande, puis l'ordre des parties). Un pilier d'une partie
 * suivante n'est ajouté que s'il n'est pas collé (écart < 2 cases sur les deux axes) à un pilier déjà posé :
 * là où les bras se croisent, leurs grilles ne s'entassent pas. Forme symétrique selon une diagonale (les deux
 * grilles sont transposées) : les deux parties sont traitées ensemble et symétriquement, un pilier de l'une
 * étant gardé s'il est aussi dans l'autre ou s'il n'est collé à aucun pilier de l'autre ; si cela n'en laisse
 * aucun, la première l'emporte comme ci-dessus. Rectangle : une seule partie, l'englobant (disposition
 * inchangée).
 */
function orthogonalCandidates(shape: RoomShape): [number, number][] {
  const cells = new Set(shapeCells(shape).map(pointKey));
  // à 1 case des murs : les 8 voisines de la case du pilier sont dans la salle
  const clear = (cx: number, cy: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!cells.has(pointKey({ x: cx + dx, y: cy + dy }))) return false;
    return true;
  };
  const same = (p: [number, number], q: [number, number]): boolean => p[0] === q[0] && p[1] === q[1];
  const near = (p: [number, number], q: [number, number]): boolean => Math.abs(p[0] - q[0]) < 2 && Math.abs(p[1] - q[1]) < 2;
  const grids = orthogonalParts(shape)
    .map((part, k) => ({ k, area: part.rect.w * part.rect.h, ps: partCandidates(part, clear) }))
    .sort((a, b) => b.ps.length - a.ps.length || b.area - a.area || a.k - b.k)
    .map((g) => g.ps);
  // piliers posés et indice de leur grille : une grille ne se rejette pas elle-même (rangées 1 et 2 d'une barre de 4)
  const out: { p: [number, number]; g: number }[] = [];
  const greedy = (): void => {
    grids.forEach((ps, g) => {
      for (const p of ps) {
        if (out.some((o) => same(o.p, p) || (o.g !== g && near(o.p, p)))) continue;
        out.push({ p, g });
      }
    });
  };
  if (!diagonalSymmetric(shape)) {
    greedy();
  } else {
    grids.forEach((ps, g) => {
      for (const p of ps) {
        if (out.some((o) => same(o.p, p))) continue;
        if (grids.some((qs, o) => o !== g && !qs.some((q) => same(p, q)) && qs.some((q) => near(p, q)))) continue;
        out.push({ p, g });
      }
    });
    if (out.length === 0) greedy();
  }
  return out.map((o) => o.p);
}

/** Candidats d'une salle ronde ou octogonale : cercle à mi-chemin du centre et du mur, 6 (côté ≤ 7) ou 8. */
function ringCandidates(shape: RoomShape): [number, number][] {
  const { x, y, w, h } = shapeBounds(shape);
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

/** Disposition des piliers d'une forme (§6), en cases, avant les retraits dus aux portes et au cartouche. */
export function pillarLayout(shape: RoomShape): [number, number][] {
  if (shape.kind === 'cave') return []; // grottes et zones : piliers naturels, aucun pilier proposé (3b §6)
  const ring = shape.kind === 'round' || shape.kind === 'octagon';
  return ring ? ringCandidates(shape) : orthogonalCandidates(shape);
}

/**
 * Centres des piliers d'une salle (§6), en cases, déterministes et sans aléa. Retirés : les piliers dont la
 * case est la case du cartouche ou 4-voisine d'une porte, et ceux qui chevaucheraient le cartouche.
 * Vide pour une salle de moins de 5×5.
 */
export function pillarCenters(room: Room, level: Level): [number, number][] {
  if (!canHavePillars(room) || room.shape.kind === 'cave') return [];
  const candidates = pillarLayout(room.shape);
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

/** Cases touchées par les piliers d'une salle, y compris les quatre cases d'un pilier à un croisement. */
export function pillarFootprint(centers: readonly [number, number][]): Set<string> {
  const cells = new Set<string>();
  for (const [cx, cy] of centers) {
    for (const x of [Math.floor(cx - HALF), Math.floor(cx + HALF)]) {
      for (const y of [Math.floor(cy - HALF), Math.floor(cy + HALF)]) cells.add(pointKey({ x, y }));
    }
  }
  return cells;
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
