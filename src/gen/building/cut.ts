import type { Rect } from '../../core/geometry';
import type { Rng } from '../../core/rng';

/** Plus petit côté d'une pièce (spec §5.2) ; une coupe laisse donc au moins 3 + 1 (mur) + 3 cases. */
export const MIN_SIDE = 3;
const SPLITTABLE = 2 * MIN_SIDE + 1;
/** Hauteur minimale d'une pièce coupée par une galerie transversale (3 + mur + galerie + mur + 3, plus de marge). */
const CROSS_MIN_H = 11;
/** Probabilité qu'une coupe horizontale possible devienne une galerie transversale. */
const CROSS_PROBABILITY = 0.5;
/** Préférence pour couper le plus grand côté. */
const LONG_SIDE_BIAS = 0.75;

/**
 * Cage d'escalier imposée impossible à tenir dans ce plan (sur l'axe, hors des ailes, chevauchante, inaccessible) :
 * un échec de tentative, que la génération sous contraintes rattrape (nouvelle tentative, puis secours).
 */
export class ImposedError extends Error {}

/** Zone de la moitié gauche à découper : le côté d'une bande, contre la galerie d'axe ou la grande salle. */
export interface Region {
  rect: Rect;
  /** Peut recevoir des galeries transversales (côtés des bandes de la galerie d'axe). */
  crossable: boolean;
}

/**
 * Nature d'un vide sans sol (spec §5.4, §6 bis) : massif plein ou vide sans explication. La pièce secrète et la
 * cage d'escalier sont des salles (`Piece.secret`, `Piece.stairs`), pas des vides.
 */
export type VoidFill = 'solid' | 'empty';

/** Morceau de la moitié gauche : pièce, galerie transversale ou vide (massif autour d'une cage imposée, vide tiré). */
export interface Piece {
  rect: Rect;
  kind: 'room' | 'gallery' | 'void';
  /** Vide : sa nature. */
  fill?: VoidFill;
  /** Pièce secrète (salle à porte unique `secret`). */
  secret?: true;
  /** Cage d'escalier (salle à porte unique, hors du compte des salles ; spec §6 bis). */
  stairs?: true;
}

/** Morceau en cours de découpe. */
export interface Work extends Piece {
  /** Touche le bord de sa zone côté axe (une galerie transversale doit rejoindre la galerie d'axe). */
  axisEdge: boolean;
  crossable: boolean;
}

const right = (r: Rect) => r.x + r.w - 1;
const bottom = (r: Rect) => r.y + r.h - 1;
const contains = (r: Rect, s: Rect) => s.x >= r.x && s.y >= r.y && right(s) <= right(r) && bottom(s) <= bottom(r);

/** Position de mur tirée dans [lo, hi], resserrée vers le milieu. */
function cutAt(rng: Rng, lo: number, hi: number): number {
  return Math.round((rng.int(lo, hi) + rng.int(lo, hi)) / 2);
}

/**
 * Isole une cage imposée `s` dans la zone `r` par coupes droites (colonnes d'abord, puis rangées dans la colonne
 * de la cage). Un reste trop étroit pour une pièce (moins de 3 cases plus le mur) est absorbé autour de la cage
 * (massif) : renvoie le rectangle de la cage agrandie et les pièces autour.
 */
function isolate(r: Rect, s: Rect): { hole: Rect; around: Rect[] } {
  const gap = (n: number) => n >= MIN_SIDE + 1; // reste ≥ 3 cases plus la case de mur
  const x0 = gap(s.x - r.x) ? s.x : r.x;
  const x1 = gap(right(r) - right(s)) ? right(s) : right(r);
  const y0 = gap(s.y - r.y) ? s.y : r.y;
  const y1 = gap(bottom(r) - bottom(s)) ? bottom(s) : bottom(r);
  const around: Rect[] = [];
  if (x0 > r.x) around.push({ x: r.x, y: r.y, w: x0 - 1 - r.x, h: r.h });
  if (x1 < right(r)) around.push({ x: x1 + 2, y: r.y, w: right(r) - x1 - 1, h: r.h });
  if (y0 > r.y) around.push({ x: x0, y: r.y, w: x1 - x0 + 1, h: y0 - 1 - r.y });
  if (y1 < bottom(r)) around.push({ x: x0, y: y1 + 2, w: x1 - x0 + 1, h: bottom(r) - y1 - 1 });
  return { hole: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, around };
}

/**
 * Découpe la moitié gauche (spec §5.2) : coupes droites successives jusqu'à `target` pièces (ou plus de coupe
 * possible), la pièce coupée tirée au prorata de son aire ; une coupe horizontale d'une pièce assez haute qui
 * touche l'axe peut devenir une galerie transversale d'une case. Les cages d'escalier imposées (`holes`, chacune
 * contenue dans une zone) sont isolées d'abord et jamais coupées ; elles ne comptent pas dans `target`.
 */
export function cutHalf(rng: Rng, regions: readonly Region[], target: number, holes: readonly Rect[] = []): Work[] {
  const work = startHalf(regions, holes);
  while (work.filter((p) => p.kind === 'room' && !p.stairs).length < target && cutOnce(rng, work));
  return work;
}

/** `outer` privé de `inner` (contenu) : bandes gauche et droite sur toute la hauteur, puis haut et bas. */
export function rectMinus(outer: Rect, inner: Rect): Rect[] {
  const out: Rect[] = [];
  const ox1 = outer.x + outer.w, oy1 = outer.y + outer.h, ix1 = inner.x + inner.w, iy1 = inner.y + inner.h;
  if (inner.x > outer.x) out.push({ x: outer.x, y: outer.y, w: inner.x - outer.x, h: outer.h });
  if (ix1 < ox1) out.push({ x: ix1, y: outer.y, w: ox1 - ix1, h: outer.h });
  if (inner.y > outer.y) out.push({ x: inner.x, y: outer.y, w: inner.w, h: inner.y - outer.y });
  if (iy1 < oy1) out.push({ x: inner.x, y: iy1, w: inner.w, h: oy1 - iy1 });
  return out;
}

/** Zones prêtes à découper, cages imposées isolées (salles `stairs`, entourées de leurs massifs). */
function startHalf(regions: readonly Region[], holes: readonly Rect[]): Work[] {
  const work: Work[] = [];
  for (const reg of regions) {
    const mine = holes.filter((s) => contains(reg.rect, s));
    let rects: { rect: Rect; axisEdge: boolean }[] = [{ rect: reg.rect, axisEdge: true }];
    for (const s of mine) {
      const host = rects.findIndex((x) => contains(x.rect, s));
      if (host < 0) throw new ImposedError('cutHalf: vides imposés qui se chevauchent');
      const h = rects[host]!;
      const { hole, around } = isolate(h.rect, s);
      rects.splice(host, 1);
      rects = rects.concat(around.map((rect) => ({ rect, axisEdge: h.axisEdge && right(rect) === right(h.rect) })));
      work.push({ rect: s, kind: 'room', stairs: true, axisEdge: false, crossable: false });
      for (const rect of rectMinus(hole, s)) work.push({ rect, kind: 'void', fill: 'solid', axisEdge: false, crossable: false });
    }
    for (const x of rects) work.push({ rect: x.rect, kind: 'room', axisEdge: x.axisEdge, crossable: reg.crossable });
  }
  return work;
}

/**
 * Une coupe de plus (sur place) : une pièce ordinaire assez grande, tirée au prorata de son aire, est coupée en
 * deux (ou en trois avec une galerie transversale). Faux si aucune pièce n'est coupable.
 */
export function cutOnce(rng: Rng, work: Work[]): boolean {
  const open = work.filter((p) => p.kind === 'room' && !p.secret && !p.stairs && (p.rect.w >= SPLITTABLE || p.rect.h >= SPLITTABLE));
  if (open.length === 0) return false;
  const p = rng.weighted(open, open.map((q) => q.rect.w * q.rect.h));
  work.splice(work.indexOf(p), 1, ...split(rng, p));
  return true;
}

function split(rng: Rng, p: Work): Work[] {
  const { x, y, w, h } = p.rect;
  const canV = w >= SPLITTABLE, canH = h >= SPLITTABLE;
  const vertical = canV && (!canH || rng.chance(w > h ? LONG_SIDE_BIAS : w < h ? 1 - LONG_SIDE_BIAS : 0.5));
  if (vertical) {
    const s = cutAt(rng, x + MIN_SIDE, x + w - 1 - MIN_SIDE); // colonne de mur
    return [
      { ...p, rect: { x, y, w: s - x, h }, axisEdge: false },
      { ...p, rect: { x: s + 1, y, w: x + w - 1 - s, h } },
    ];
  }
  if (p.crossable && p.axisEdge && h >= CROSS_MIN_H && rng.chance(CROSS_PROBABILITY)) {
    // Galerie transversale : mur, couloir d'une case, mur. Coupe horizontale : les trois morceaux gardent la
    // largeur `w` de la pièce, déjà ≥ 3 (MIN_SIDE) ; seules les hauteurs sont contrôlées (≥ 3 chacune).
    const s = cutAt(rng, y + MIN_SIDE + 1, y + h - 2 - MIN_SIDE);
    return [
      { ...p, rect: { x, y, w, h: s - 1 - y }, crossable: false },
      { rect: { x, y: s, w, h: 1 }, kind: 'gallery', axisEdge: true, crossable: false },
      { ...p, rect: { x, y: s + 2, w, h: y + h - 2 - s }, crossable: false },
    ];
  }
  const s = cutAt(rng, y + MIN_SIDE, y + h - 1 - MIN_SIDE); // rangée de mur
  return [
    { ...p, rect: { x, y, w, h: s - y } },
    { ...p, rect: { x, y: s + 1, w, h: y + h - 1 - s } },
  ];
}
