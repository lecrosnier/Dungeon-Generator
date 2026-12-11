import type { Point, Rect } from '../core/geometry';
import { f } from './fmt';

/** Emplacement de passage : le contour y suit les bords de case (jambages droits), spec 3b §6. */
export interface OrganicPin {
  /** Première case du passage (porte) ; les autres cases suivent le long de la porte (x si 'h', y si 'v'). */
  at: Point;
  /** Comme `Door.orientation` : 'h' = porte posée en travers d'un passage vertical. */
  orientation: 'h' | 'v';
  width: number;
}

/** Résultat complet : boucles et cases de sol dont une partie est hors du contour lissé. */
export interface OrganicResult {
  loops: Point[][];
  /** Cases de sol (clés `x,y`) dont au moins un échantillon est hors du contour. */
  partial: Set<string>;
}

/** Échantillons par case (pas de 0,25 case). */
const SUB = 4;
/** Écart type du flou gaussien des cases (en cases). */
const SIGMA = 0.5;
/** Portée du noyau au-delà du bord de la case (en cases). */
const REACH = 2;
/** Rayon garanti autour du squelette des cases (centres et liaisons 4-connexes) : boyau d'une case ≥ 0,8 malgré la simplification. */
const SKELETON_R = 0.46;
/** Débord maximal du sol lissé dans une case de roche : deux espaces séparés d'une case ne se touchent jamais. */
const SPILL = 0.3;
/** Bruit « encre » du contour (en cases) : deux octaves de bruit de valeur. */
const NOISE = [{ amp: 0.15, scale: 2.5, off: 0 }, { amp: 0.08, scale: 1.1, off: 37.17 }] as const;
/** Bande (en distance au bord du flou) où le bruit est ajouté : au-delà de 2,5 fois son amplitude, inutile. */
const NOISE_BAND = 0.6;
/** Décalage du champ exact des emplacements : le contour tombe à 0,004 du bord de case (0 au centième). */
const PIN_BIAS = 0.004;
/** Fondu entre champ exact et champ lissé autour d'un emplacement (en cases). */
const PIN_FADE = 0.5;
/** Tolérance de simplification des boucles (Douglas-Peucker, en cases). */
const SIMPLIFY = 0.03;

/** Fonction de répartition de la loi normale (Abramowitz-Stegun 7.1.26). */
function phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Valeur pseudo-aléatoire dans [-1, 1] d'un sommet entier (hachage entier, sans état). */
function lattice(ix: number, iy: number, salt: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/** Bruit de valeur lissé (interpolation smoothstep), ne dépend que de la position. */
function valueNoise(x: number, y: number, salt: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = lattice(ix, iy, salt), b = lattice(ix + 1, iy, salt);
  const c = lattice(ix, iy + 1, salt), d = lattice(ix + 1, iy + 1, salt);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

function noiseAt(x: number, y: number): number {
  let n = 0;
  NOISE.forEach((o, k) => { n += o.amp * valueNoise(x / o.scale + o.off, y / o.scale + o.off, k + 1); });
  return n;
}

/**
 * Squelette d'une case selon ses liaisons (bits : est, ouest, sud, nord) : SKELETON_R − distance au centre et
 * aux demi-liaisons, pour les (SUB+1)² échantillons de la case.
 */
const SKELETON_TABLES: readonly Float64Array[] = Array.from({ length: 16 }, (_, mask) => {
  const tab = new Float64Array((SUB + 1) * (SUB + 1));
  const ends: [number, number][] = [];
  if (mask & 1) ends.push([1, 0.5]);
  if (mask & 2) ends.push([0, 0.5]);
  if (mask & 4) ends.push([0.5, 1]);
  if (mask & 8) ends.push([0.5, 0]);
  for (let b = 0; b <= SUB; b++) {
    for (let a = 0; a <= SUB; a++) {
      const x = a / SUB, y = b / SUB;
      let d = Math.hypot(x - 0.5, y - 0.5);
      for (const [ex, ey] of ends) d = Math.min(d, segDist(x, y, 0.5, 0.5, ex, ey));
      tab[b * (SUB + 1) + a] = SKELETON_R - d;
    }
  }
  return tab;
});

const spillCache = new Map<number, Float64Array>();

/**
 * Plafond du champ des SUB² échantillons d'une case de base, selon ses 9 voisines de sol (bits ligne par ligne,
 * de (−1,−1) à (1,1)) : +∞ dans le sol, SPILL − distance au sol à moins d'une case, −1 au-delà.
 */
function spillCaps(mask: number): Float64Array {
  let caps = spillCache.get(mask);
  if (caps) return caps;
  caps = new Float64Array(SUB * SUB);
  for (let b = 0; b < SUB; b++) {
    for (let a = 0; a < SUB; a++) {
      const x = a / SUB, y = b / SUB;
      let d = Infinity;
      for (let bit = 0; bit < 9; bit++) {
        if (!(mask & (1 << bit))) continue;
        d = Math.min(d, squareDist(x, y, (bit % 3) - 1, Math.floor(bit / 3) - 1));
      }
      caps[b * SUB + a] = d === 0 ? Infinity : d === Infinity ? -1 : SPILL - d;
    }
  }
  spillCache.set(mask, caps);
  return caps;
}

/** Distance d'un point au segment [a, b]. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
}

/** Distance d'un point au carré unité de coin (cx, cy). */
function squareDist(px: number, py: number, cx: number, cy: number): number {
  const dx = Math.max(cx - px, 0, px - cx - 1), dy = Math.max(cy - py, 0, py - cy - 1);
  return Math.hypot(dx, dy);
}

/**
 * Contours lissés d'un ensemble de cases (grottes, boyaux, zones), spec 3b §6 : marching squares au pas de
 * 0,25 case sur un champ = flou gaussien des cases (σ = 0,5) + bruit d'encre, au moins le squelette des cases
 * élargi à 0,46 (un boyau d'une case garde ≥ 0,8 de large une fois simplifié), au plus 0,3 case de débord dans la roche.
 * Boucles horaires à l'écran (sol à droite), ordre déterministe, sommets au centième.
 * Autour de chaque emplacement (`pins`), le contour suit les bords de case sur une case de part et d'autre.
 */
export function organicContours(
  isFloor: (x: number, y: number) => boolean, frame: Rect,
  pins: readonly OrganicPin[],
): Point[][] {
  return organicGeometry(isFloor, frame, pins).loops;
}

export function organicGeometry(
  isFloor: (x: number, y: number) => boolean, frame: Rect,
  pins: readonly OrganicPin[],
): OrganicResult {
  // Cases de sol dans le cadre, et leur boîte englobante.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let y = frame.y; y < frame.y + frame.h; y++) {
    for (let x = frame.x; x < frame.x + frame.w; x++) {
      if (!isFloor(x, y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (minX === Infinity) return { loops: [], partial: new Set() };
  const M = REACH + 1;
  const X0 = minX - M, Y0 = minY - M;
  const W = maxX - minX + 1 + 2 * M, H = maxY - minY + 1 + 2 * M;
  const occ = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isFloor(X0 + x, Y0 + y)) occ[y * W + x] = 1;
  const cell = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? occ[y * W + x]! : 0);

  const NX = W * SUB + 1, NY = H * SUB + 1;
  // Noyau : contribution d'une case à un échantillon, selon k = indice d'échantillon − SUB × indice de case.
  const KMIN = -REACH * SUB, KMAX = (REACH + 1) * SUB;
  const kernel = new Float64Array(KMAX - KMIN + 1);
  for (let k = KMIN; k <= KMAX; k++) {
    const u = k / SUB - 0.5;
    kernel[k - KMIN] = phi((u + 0.5) / SIGMA) - phi((u - 0.5) / SIGMA);
  }
  // Flou séparable : lignes de cases × colonnes d'échantillons, puis échantillons × échantillons.
  const gx = new Float64Array(H * NX);
  for (let cy = 0; cy < H; cy++) {
    for (let cx = 0; cx < W; cx++) {
      if (!occ[cy * W + cx]) continue;
      const i0 = Math.max(0, cx * SUB + KMIN), i1 = Math.min(NX - 1, cx * SUB + KMAX);
      for (let i = i0; i <= i1; i++) gx[cy * NX + i]! += kernel[i - cx * SUB - KMIN]!;
    }
  }
  const field = new Float64Array(NX * NY);
  const scale = SIGMA * Math.sqrt(2 * Math.PI); // pente inverse au bord : champ ≈ distance signée
  for (let j = 0; j < NY; j++) {
    const cy0 = Math.max(0, Math.ceil((j - KMAX) / SUB)), cy1 = Math.min(H - 1, Math.floor((j - KMIN) / SUB));
    for (let i = 0; i < NX; i++) {
      let v = 0;
      for (let cy = cy0; cy <= cy1; cy++) v += gx[cy * NX + i]! * kernel[j - cy * SUB - KMIN]!;
      // bruit seulement près du bord (ailleurs il ne change pas le signe du champ) : économie de calcul
      const base = (v - 0.5) * scale;
      field[j * NX + i] = Math.abs(base) < NOISE_BAND ? base + noiseAt(X0 + i / SUB, Y0 + j / SUB) : base;
    }
  }

  // Squelette : au moins SKELETON_R − distance aux centres et aux liaisons 4-connexes (dans chaque case de sol).
  for (let cy = 0; cy < H; cy++) {
    for (let cx = 0; cx < W; cx++) {
      if (!occ[cy * W + cx]) continue;
      // case entourée de sol : le champ y est déjà nettement positif
      let inner = true;
      for (let dy = -1; dy <= 1 && inner; dy++) for (let dx = -1; dx <= 1; dx++) if (!cell(cx + dx, cy + dy)) { inner = false; break; }
      if (inner) continue;
      const mask = (cell(cx + 1, cy) ? 1 : 0) | (cell(cx - 1, cy) ? 2 : 0) | (cell(cx, cy + 1) ? 4 : 0) | (cell(cx, cy - 1) ? 8 : 0);
      const tab = SKELETON_TABLES[mask]!;
      for (let b = 0; b <= SUB; b++) {
        for (let a = 0; a <= SUB; a++) {
          const k = (cy * SUB + b) * NX + cx * SUB + a;
          const t = tab[b * (SUB + 1) + a]!;
          if (t > field[k]!) field[k] = t;
        }
      }
    }
  }

  // Débord : hors des cases de sol, au plus SPILL − distance au sol. Par case de base (échantillons dont le
  // coin haut-gauche de case est (bx, by)) : cases de sol voisines relevées une fois.
  for (let by = 0; by < H; by++) {
    for (let bx = 0; bx < W; bx++) {
      let mask = 0;
      for (let dy = -1, bit = 0; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++, bit++) if (cell(bx + dx, by + dy)) mask |= 1 << bit;
      if (mask === 511) continue; // tous les échantillons sont dans le sol
      const caps = spillCaps(mask);
      for (let b = 0; b < SUB; b++) {
        const j = by * SUB + b;
        if (j >= NY) continue;
        for (let a = 0; a < SUB; a++) {
          const i = bx * SUB + a;
          if (i >= NX) continue;
          const cap = caps[b * SUB + a]!;
          const k = j * NX + i;
          if (field[k]! > cap) field[k] = cap;
        }
      }
    }
  }
  // dernière ligne et dernière colonne d'échantillons : hors de toute case de sol (marge du cadre)
  for (let i = 0; i < NX; i++) field[(NY - 1) * NX + i] = -1;
  for (let j = 0; j < NY; j++) field[j * NX + NX - 1] = -1;

  // Emplacements : champ exact (distance signée aux bords de case), fondu sur PIN_FADE autour.
  for (const pin of pins) applyPin(pin, field, NX, NY, X0, Y0, cell);

  const partial = new Set<string>();
  for (let cy = 0; cy < H; cy++) {
    for (let cx = 0; cx < W; cx++) {
      if (!occ[cy * W + cx]) continue;
      let out = false;
      for (let b = 0; b <= SUB && !out; b++) {
        for (let a = 0; a <= SUB; a++) {
          if (field[(cy * SUB + b) * NX + cx * SUB + a]! <= 0) { out = true; break; }
        }
      }
      if (out) partial.add(`${X0 + cx},${Y0 + cy}`);
    }
  }

  // Coins des jambages gardés tels quels : la simplification ne doit pas fondre un jambage dans la paroi voisine.
  const rects = pins.map(pinRect);
  const pinned = (p: Point) => rects.some((r) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1);
  const loops = march(field, NX, NY, X0, Y0).map((lp) => roundLoop(simplify(lp, pinned)));
  return { loops: loops.filter((lp) => lp.length >= 3), partial };
}

/**
 * Rectangle (en cases, repère du plan) : le passage et une case de part et d'autre dans son sens ; le long de la
 * porte, une demi-case de roche au-delà de chaque paroi (assez pour les jambages, sans redresser une bouche de
 * galerie ou une paroi voisine).
 */
function pinRect(pin: OrganicPin): { x0: number; x1: number; y0: number; y1: number } {
  const { x, y } = pin.at;
  return pin.orientation === 'h' // porte le long de x : passage vertical
    ? { x0: x - 0.5, x1: x + pin.width + 0.5, y0: y - 1, y1: y + 2 }
    : { x0: x - 1, x1: x + 2, y0: y - 0.5, y1: y + pin.width + 0.5 };
}

function applyPin(
  pin: OrganicPin, field: Float64Array, NX: number, NY: number, X0: number, Y0: number,
  cell: (x: number, y: number) => number,
): void {
  const a = pinRect(pin);
  const r = { x0: a.x0 - X0, x1: a.x1 - X0, y0: a.y0 - Y0, y1: a.y1 - Y0 };
  const i0 = Math.max(0, Math.floor((r.x0 - PIN_FADE) * SUB)), i1 = Math.min(NX - 1, Math.ceil((r.x1 + PIN_FADE) * SUB));
  const j0 = Math.max(0, Math.floor((r.y0 - PIN_FADE) * SUB)), j1 = Math.min(NY - 1, Math.ceil((r.y1 + PIN_FADE) * SUB));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const lx = i / SUB, ly = j / SUB;
      const out = Math.max(r.x0 - lx, 0, lx - r.x1, r.y0 - ly, 0, ly - r.y1);
      const w = Math.max(0, 1 - out / PIN_FADE);
      if (w <= 0) continue;
      // distance signée exacte aux cases de sol (voisinage 2 cases)
      const bx = Math.floor(lx), by = Math.floor(ly);
      let dIn = Infinity, dOut = Infinity;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const d = squareDist(lx, ly, bx + dx, by + dy);
          if (cell(bx + dx, by + dy)) dIn = Math.min(dIn, d); else dOut = Math.min(dOut, d);
        }
      }
      const exact = (dIn === 0 ? Math.min(dOut, 2) : -Math.min(dIn, 2)) + PIN_BIAS;
      const k = j * NX + i;
      field[k] = w * exact + (1 - w) * field[k]!;
    }
  }
}

/**
 * Marching squares orientés (dedans = champ > 0 à droite du sens de parcours, horaire à l'écran).
 * Les points de passage sont repérés par l'arête d'échantillons qui les porte : chaînage exact, sans
 * comparaison de flottants ; boucles parcourues depuis la plus petite arête, dans l'ordre des arêtes.
 */
function march(field: Float64Array, NX: number, NY: number, X0: number, Y0: number): Point[][] {
  const V = (i: number, j: number) => field[j * NX + i]!;
  // arête horizontale (i,j)-(i+1,j) : 2·(j·NX+i) ; verticale (i,j)-(i,j+1) : 2·(j·NX+i)+1
  const next = new Map<number, number>();
  const hE = (i: number, j: number) => 2 * (j * NX + i);
  const vE = (i: number, j: number) => 2 * (j * NX + i) + 1;
  for (let j = 0; j < NY - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const a = V(i, j), b = V(i + 1, j), c = V(i + 1, j + 1), d = V(i, j + 1);
      const code = (a > 0 ? 8 : 0) | (b > 0 ? 4 : 0) | (c > 0 ? 2 : 0) | (d > 0 ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const T = hE(i, j), B = hE(i, j + 1), L = vE(i, j), R = vE(i + 1, j);
      const link = (p: number, q: number) => next.set(p, q);
      switch (code) {
        case 1: link(L, B); break;
        case 14: link(B, L); break;
        case 2: link(B, R); break;
        case 13: link(R, B); break;
        case 4: link(R, T); break;
        case 11: link(T, R); break;
        case 8: link(T, L); break;
        case 7: link(L, T); break;
        case 3: link(L, R); break;
        case 12: link(R, L); break;
        case 6: link(B, T); break;
        case 9: link(T, B); break;
        case 5:
          if (a + b + c + d > 0) { link(L, T); link(R, B); } else { link(R, T); link(L, B); }
          break;
        case 10:
          if (a + b + c + d > 0) { link(T, R); link(B, L); } else { link(T, L); link(B, R); }
          break;
      }
    }
  }
  const pointOf = (e: number): Point => {
    const k = e >> 1;
    const i = k % NX, j = (k - i) / NX;
    const va = V(i, j);
    if (e & 1) {
      const vb = V(i, j + 1);
      return { x: X0 + i / SUB, y: Y0 + (j + va / (va - vb)) / SUB };
    }
    const vb = V(i + 1, j);
    return { x: X0 + (i + va / (va - vb)) / SUB, y: Y0 + j / SUB };
  };
  const starts = [...next.keys()].sort((p, q) => p - q);
  const seen = new Set<number>();
  const loops: Point[][] = [];
  for (const s of starts) {
    if (seen.has(s)) continue;
    const loop: Point[] = [];
    let e = s;
    while (!seen.has(e)) {
      seen.add(e);
      loop.push(pointOf(e));
      const n = next.get(e);
      if (n === undefined) break;
      e = n;
    }
    loops.push(loop);
  }
  return loops;
}

/**
 * Douglas-Peucker sur une boucle fermée (pile explicite), à SIMPLIFY près ; les sommets `pinned` qui ne sont pas alignés avec leurs deux voisins (coins
 * des jambages) sont toujours gardés.
 */
function simplify(lp: readonly Point[], pinned: (p: Point) => boolean): Point[] {
  const n = lp.length;
  if (n < 4) return [...lp];
  // coupe : premier point et le plus éloigné de lui
  let far = 0, farD = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(lp[i]!.x - lp[0]!.x, lp[i]!.y - lp[0]!.y);
    if (d > farD) { farD = d; far = i; }
  }
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[far] = 1;
  for (let i = 0; i < n; i++) {
    const p = lp[i]!;
    if (!pinned(p)) continue;
    const a = lp[(i - 1 + n) % n]!, b = lp[(i + 1) % n]!;
    if (Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > 1e-6) keep[i] = 1;
  }
  const stack: [number, number][] = [[0, far], [far, n]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const a = lp[s]!, b = lp[e % n]!;
    let best = -1, bestD = SIMPLIFY;
    for (let i = s + 1; i < e; i++) {
      const p = lp[i]!;
      const d = segDist(p.x, p.y, a.x, a.y, b.x, b.y);
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([s, best], [best, e]);
    }
  }
  return lp.filter((_, i) => keep[i]);
}

/** Sommets arrondis au centième (murs, sol et grille partagent les mêmes sommets), doublons retirés. */
function roundLoop(lp: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of lp) {
    const q = { x: Number(f(p.x)), y: Number(f(p.y)) };
    const last = out[out.length - 1];
    if (!last || last.x !== q.x || last.y !== q.y) out.push(q);
  }
  while (out.length > 1 && out[0]!.x === out[out.length - 1]!.x && out[0]!.y === out[out.length - 1]!.y) out.pop();
  return out;
}
