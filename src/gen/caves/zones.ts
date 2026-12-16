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
 * Le sol est supposé 4-connexe (une case non atteinte serait omise). `fixed` (multi-niveaux) : groupes de cases
 * de sol imposés comme premières zones (entiers, d'un seul tenant) ; les graines restent à `minSpacing` de leur
 * case centrale.
 */
export function splitZones(floor: ReadonlySet<string>, minSpacing: number, maxZones = Infinity, fixed: readonly (readonly Point[])[] = []): Point[][] {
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
  const taken = new Set(fixed.flat().map(pointKey));
  const centres = fixed.map((g) => g[Math.floor(g.length / 2)] as Point);
  const seeds: Point[] = [];
  const min2 = minSpacing * minSpacing;
  for (const { p } of peaks) {
    if (centres.length + seeds.length >= maxZones) break;
    if (taken.has(pointKey(p))) continue;
    if ([...centres, ...seeds].every((s) => (s.x - p.x) ** 2 + (s.y - p.y) ** 2 >= min2)) seeds.push(p);
  }

  // Croissance simultanée : parcours en largeur multi-sources, groupes imposés puis graines dans l'ordre.
  const label = new Int32Array(f.w * f.h).fill(-1);
  const zones: Point[][] = [...fixed.map((g) => [...g]), ...seeds.map((s) => [s])];
  const queue: Point[] = [];
  fixed.forEach((g, i) => { for (const c of g) { label[at(c.x, c.y)] = i; queue.push(c); } });
  seeds.forEach((s, i) => { label[at(s.x, s.y)] = fixed.length + i; queue.push(s); });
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
 * une troisième zone qui reste d'un seul tenant, passe à l'une des deux zones. Comptes de contacts (4-voisins
 * et diagonaux) par paire de zones tenus à jour à chaque déplacement ; échec rapide dès qu'un déplacement se
 * répète (va-et-vient) ou qu'aucun coin ne convient. Modifie `zones` ; faux si un contact ne peut être réparé.
 */
export function repairDiagonalContacts(zones: Point[][]): boolean {
  const n = zones.length;
  if (n < 2) return true;
  const f = frameOf(zones.flat());
  const at = (x: number, y: number) => (y - f.y0) * f.w + (x - f.x0);
  const owner = new Int32Array(f.w * f.h).fill(-1);
  zones.forEach((z, i) => { for (const c of z) owner[at(c.x, c.y)] = i; });
  const pair = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  const side = new Map<number, number>();
  const diag = new Map<number, number>();
  const bump = (m: Map<number, number>, a: number, b: number, d: number) => {
    const k = pair(a, b);
    m.set(k, (m.get(k) ?? 0) + d);
  };
  const bad = new Set<number>();
  const recheck = (k: number) => {
    if ((diag.get(k) ?? 0) > 0 && (side.get(k) ?? 0) === 0) bad.add(k);
    else bad.delete(k);
  };
  // Contacts initiaux (chaque paire de cases comptée une fois : voisines vers l'est/le sud, diagonales vers le sud).
  zones.forEach((z, i) => {
    for (const c of z) {
      for (const d of [{ x: 1, y: 0 }, { x: 0, y: 1 }]) {
        const o = owner[at(c.x + d.x, c.y + d.y)] as number;
        if (o >= 0 && o !== i) bump(side, i, o, 1);
      }
      for (const d of [{ x: 1, y: 1 }, { x: -1, y: 1 }]) {
        const o = owner[at(c.x + d.x, c.y + d.y)] as number;
        if (o >= 0 && o !== i) bump(diag, i, o, 1);
      }
    }
  });
  for (const k of diag.keys()) recheck(k);

  /** Déplace la case `p` de sa zone vers la zone `to`, en tenant les comptes à jour. */
  const move = (p: Point, to: number) => {
    const from = owner[at(p.x, p.y)] as number;
    const touched = new Set<number>();
    for (const [m, dirs] of [[side, N4], [diag, N8.slice(4)]] as const) {
      for (const d of dirs) {
        const o = owner[at(p.x + d.x, p.y + d.y)] as number;
        if (o < 0) continue;
        if (o !== from) { bump(m, from, o, -1); touched.add(pair(from, o)); }
        if (o !== to) { bump(m, to, o, 1); touched.add(pair(to, o)); }
      }
    }
    owner[at(p.x, p.y)] = to;
    zones[from] = (zones[from] as Point[]).filter((c) => c.x !== p.x || c.y !== p.y);
    (zones[to] as Point[]).push(p);
    for (const k of touched) recheck(k);
  };

  const tried = new Set<string>();
  for (let guard = 0; guard < 2 * n + 16; guard++) {
    const first = bad.values().next();
    if (first.done) return true;
    const a = Math.floor(first.value / n), b = first.value % n;
    // Un contact diagonal de la paire (a, b).
    let p: Point | null = null, q: Point | null = null;
    for (const c of zones[a] as Point[]) {
      const d = N8.slice(4).find((e) => owner[at(c.x + e.x, c.y + e.y)] === b);
      if (d) { p = c; q = { x: c.x + d.x, y: c.y + d.y }; break; }
    }
    if (!p || !q) return false; // comptes incohérents : ne devrait pas arriver
    let fixed = false;
    for (const corner of [{ x: q.x, y: p.y }, { x: p.x, y: q.y }]) {
      const c = owner[at(corner.x, corner.y)] as number;
      if (c < 0) continue;
      const donor = (zones[c] as Point[]).filter((x) => x.x !== corner.x || x.y !== corner.y);
      if (donor.length === 0 || !connected(donor)) continue;
      // La case du coin est 4-voisine de p (zone a) et de q (zone b) : les deux deviennent contiguës.
      for (const to of [a, b]) {
        const key = `${pointKey(corner)}>${to}`;
        if (tried.has(key)) continue;
        tried.add(key);
        move(corner, to);
        fixed = true;
        break;
      }
      if (fixed) break;
    }
    if (!fixed) return false;
  }
  return bad.size === 0;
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
