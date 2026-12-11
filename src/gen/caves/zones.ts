import { pointKey, type Point } from '../../core/geometry';
import { N4 } from '../constants';

const N8: readonly Point[] = [...N4, { x: -1, y: -1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: 1, y: 1 }];

/** Décode une clé `pointKey`. */
export function keyPoint(k: string): Point {
  const i = k.indexOf(',');
  return { x: Number(k.slice(0, i)), y: Number(k.slice(i + 1)) };
}

/** Grille couvrant l'englobant des cases, élargi d'une case (bord toujours vide). */
interface Frame { x0: number; y0: number; w: number; h: number }

function frameOf(cells: readonly Point[]): Frame {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of cells) {
    if (c.x < x0) x0 = c.x;
    if (c.y < y0) y0 = c.y;
    if (c.x > x1) x1 = c.x;
    if (c.y > y1) y1 = c.y;
  }
  return { x0: x0 - 1, y0: y0 - 1, w: x1 - x0 + 3, h: y1 - y0 + 3 };
}

/**
 * Distance de chaque case de sol à la roche (chanfrein 1 / √2, deux passes) ; 0 hors du sol. Une case de sol
 * qui touche la roche vaut 1.
 */
function rockDistance(f: Frame, solid: Uint8Array): Float32Array {
  const { w, h } = f;
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = solid[i] ? Infinity : 0;
  const D = Math.SQRT2;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!solid[i]) continue;
      d[i] = Math.min(d[i] as number, (d[i - 1] as number) + 1, (d[i - w] as number) + 1, (d[i - w - 1] as number) + D, (d[i - w + 1] as number) + D);
    }
  }
  for (let y = h - 2; y >= 1; y--) {
    for (let x = w - 2; x >= 1; x--) {
      const i = y * w + x;
      if (!solid[i]) continue;
      d[i] = Math.min(d[i] as number, (d[i + 1] as number) + 1, (d[i + w] as number) + 1, (d[i + w + 1] as number) + D, (d[i + w - 1] as number) + D);
    }
  }
  return d;
}

/**
 * Découpe du sol d'une caverne en zones (3b §5.2) : graines aux maxima locaux de la distance à la roche, prises
 * de la plus éloignée de la roche à la moins éloignée, chacune à au moins `minSpacing` cases (centre à centre)
 * des graines déjà prises ; au plus `maxZones` graines (les premières). Les cases sont partagées par croissance
 * simultanée (4-voisinage) depuis les graines : chaque zone est 4-connexe. Chaque zone commence par sa graine.
 * Le sol est supposé 4-connexe (une case non atteinte serait omise).
 */
export function splitZones(floor: ReadonlySet<string>, minSpacing: number, maxZones = Infinity): Point[][] {
  if (floor.size === 0) return [];
  const cells = [...floor].map(keyPoint);
  const f = frameOf(cells);
  const at = (x: number, y: number) => (y - f.y0) * f.w + (x - f.x0);
  const solid = new Uint8Array(f.w * f.h);
  for (const c of cells) solid[at(c.x, c.y)] = 1;
  const dist = rockDistance(f, solid);

  // Maxima locaux (≥ leurs 8 voisines), du plus loin de la roche au plus près ; égalité : y puis x.
  const peaks: { p: Point; d: number }[] = [];
  for (const c of cells) {
    const d = dist[at(c.x, c.y)] as number;
    if (N8.every((n) => (dist[at(c.x + n.x, c.y + n.y)] as number) <= d)) peaks.push({ p: c, d });
  }
  peaks.sort((a, b) => b.d - a.d || a.p.y - b.p.y || a.p.x - b.p.x);
  const seeds: Point[] = [];
  const min2 = minSpacing * minSpacing;
  for (const { p } of peaks) {
    if (seeds.length >= maxZones) break;
    if (seeds.every((s) => (s.x - p.x) ** 2 + (s.y - p.y) ** 2 >= min2)) seeds.push(p);
  }

  // Croissance simultanée : parcours en largeur multi-sources, graines dans l'ordre.
  const label = new Int32Array(f.w * f.h).fill(-1);
  const zones: Point[][] = seeds.map((s) => [s]);
  const queue: Point[] = [];
  seeds.forEach((s, i) => { label[at(s.x, s.y)] = i; queue.push(s); });
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head] as Point;
    const z = label[at(c.x, c.y)] as number;
    for (const n of N4) {
      const q = { x: c.x + n.x, y: c.y + n.y };
      const i = at(q.x, q.y);
      if (!solid[i] || label[i] !== -1) continue;
      label[i] = z;
      (zones[z] as Point[]).push(q);
      queue.push(q);
    }
  }
  return zones;
}

/** Paires de zones 4-voisines (indices a < b), dans l'ordre (a, b). */
export function zoneContacts(zones: readonly (readonly Point[])[]): [number, number][] {
  const owner = new Map<string, number>();
  zones.forEach((z, i) => { for (const c of z) owner.set(pointKey(c), i); });
  const pairs = new Set<number>();
  const n = zones.length;
  zones.forEach((z, i) => {
    for (const c of z) {
      for (const d of N4) {
        const o = owner.get(pointKey({ x: c.x + d.x, y: c.y + d.y }));
        if (o !== undefined && o > i) pairs.add(i * n + o);
      }
    }
  });
  return [...pairs].sort((p, q) => p - q).map((p) => [Math.floor(p / n), p % n]);
}

/**
 * Supprime les contacts seulement diagonaux entre zones (deux zones 8-voisines mais pas 4-voisines : interdit
 * par la règle d'écart, une connexion open exigeant des zones contiguës). Une des deux cases du coin, prise à
 * une troisième zone qui reste d'un seul tenant, passe à l'une des deux zones. Modifie `zones` ; faux si un
 * contact ne peut être réparé.
 */
export function repairDiagonalContacts(zones: Point[][]): boolean {
  const owner = new Map<string, number>();
  zones.forEach((z, i) => { for (const c of z) owner.set(pointKey(c), i); });
  const touch4 = (a: number, b: number) =>
    (zones[a] as Point[]).some((c) => N4.some((d) => owner.get(pointKey({ x: c.x + d.x, y: c.y + d.y })) === b));
  for (let guard = 0; guard < 4 * zones.length + 16; guard++) {
    const bad = findDiagonal(zones, owner, touch4);
    if (!bad) return true;
    const { p, q, a } = bad;
    let fixed = false;
    for (const corner of [{ x: q.x, y: p.y }, { x: p.x, y: q.y }]) {
      const c = owner.get(pointKey(corner));
      if (c === undefined) continue;
      const donor = (zones[c] as Point[]).filter((x) => x.x !== corner.x || x.y !== corner.y);
      if (donor.length === 0 || !connected(donor)) continue;
      // La case du coin est 4-voisine de p (zone a) et de q (zone b) : a et b deviennent contiguës.
      zones[c] = donor;
      (zones[a] as Point[]).push(corner);
      owner.set(pointKey(corner), a);
      fixed = true;
      break;
    }
    if (!fixed) return false;
  }
  return false;
}

function findDiagonal(
  zones: readonly Point[][],
  owner: ReadonlyMap<string, number>,
  touch4: (a: number, b: number) => boolean,
): { p: Point; q: Point; a: number; b: number } | null {
  const checked = new Set<string>();
  for (let a = 0; a < zones.length; a++) {
    for (const p of zones[a] as Point[]) {
      for (const d of N8.slice(4)) {
        const q = { x: p.x + d.x, y: p.y + d.y };
        const b = owner.get(pointKey(q));
        if (b === undefined || b === a) continue;
        const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
        if (checked.has(key)) continue;
        if (touch4(a, b)) { checked.add(key); continue; }
        return { p, q, a, b };
      }
    }
  }
  return null;
}

/** Les cases forment-elles un seul ensemble 4-connexe ? */
function connected(cells: readonly Point[]): boolean {
  const set = new Set(cells.map(pointKey));
  const seen = new Set([pointKey(cells[0] as Point)]);
  const queue = [cells[0] as Point];
  for (let h = 0; h < queue.length; h++) {
    for (const d of N4) {
      const q = { x: (queue[h] as Point).x + d.x, y: (queue[h] as Point).y + d.y };
      const k = pointKey(q);
      if (set.has(k) && !seen.has(k)) { seen.add(k); queue.push(q); }
    }
  }
  return seen.size === set.size;
}
