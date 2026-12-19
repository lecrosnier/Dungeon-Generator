import { OPPOSITE_SIDE, type Side } from '../../core/geometry';
import type { Rng } from '../../core/rng';
import type { Mark } from '../../decor/marks';
import type { PlacedProp } from '../../decor/place';
import type { Crack, Rail, Rockfall } from '../../decor/stateEffects';
import type { PropId } from '../../decor/types';
import { f } from '../fmt';

/**
 * Dessin d'un objet posé (spec §6.2), en coordonnées de cases. `ink`, `paper` et `stroke` viennent du style ;
 * `rng` n'est pas null pour les styles encrés, qui décalent légèrement les sommets (trait à main levée).
 */
export type PropDraw = (p: PlacedProp, ink: string, paper: string, stroke: number, rng: Rng | null) => string;

/** Amplitude du décalage des sommets des styles encrés (en cases). */
const JITTER = 0.025;
/** Opacité des aplats (fosses, braises, intérieur des grilles) : pas de remplissage noir, en Plan bleu non plus. */
const TONE = 0.25;

type Pt = readonly [number, number];

/**
 * Crayon d'un objet : coordonnées locales `(u, v)` de l'empreinte à la rotation 0 (`u` le long du mur, `v` en
 * profondeur depuis le mur, de 0 à `W` et `H`), converties dans le plan selon la rotation horaire de l'objet.
 */
class Pen {
  readonly W: number;
  readonly H: number;
  private readonly out: string[] = [];

  constructor(
    private readonly p: PlacedProp,
    readonly ink: string,
    readonly paper: string,
    readonly sw: number,
    private readonly rng: Rng | null,
  ) {
    const turned = p.rot === 90 || p.rot === 270;
    this.W = turned ? p.h : p.w;
    this.H = turned ? p.w : p.h;
  }

  private jit(): number {
    return this.rng ? (this.rng.next() - 0.5) * 2 * JITTER : 0;
  }

  /** Point local → plan, sans décalage. */
  private map(u: number, v: number): Pt {
    const { x, y, rot } = this.p;
    switch (rot) {
      case 0: return [x + u, y + v];
      case 90: return [x + this.H - v, y + u];
      case 180: return [x + this.W - u, y + this.H - v];
      case 270: return [x + v, y + this.W - u];
    }
  }

  /** Point local → plan, avec le décalage à main levée des styles encrés. */
  pt(u: number, v: number): string {
    const [X, Y] = this.map(u, v);
    return `${f(X + this.jit())} ${f(Y + this.jit())}`;
  }

  poly(pts: readonly Pt[], close = true): string {
    return 'M' + pts.map(([u, v]) => this.pt(u, v)).join('L') + (close ? 'Z' : '');
  }

  rectD(u: number, v: number, w: number, h: number): string {
    return this.poly([[u, v], [u + w, v], [u + w, v + h], [u, v + h]]);
  }

  /** Rectangle aux coins coupés de `c`. */
  chamferD(u: number, v: number, w: number, h: number, c: number): string {
    return this.poly([
      [u + c, v], [u + w - c, v], [u + w, v + c], [u + w, v + h - c],
      [u + w - c, v + h], [u + c, v + h], [u, v + h - c], [u, v + c],
    ]);
  }

  /** Contour fermé lissé passant près des sommets (courbes par les milieux des côtés). */
  blobD(pts: readonly Pt[]): string {
    const n = pts.length;
    const mid = (i: number): Pt => {
      const a = pts[i % n]!, b = pts[(i + 1) % n]!;
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    };
    let d = `M${this.pt(...mid(n - 1))}`;
    for (let i = 0; i < n; i++) d += `Q${this.pt(...pts[i]!)} ${this.pt(...mid(i))}`;
    return d + 'Z';
  }

  /** Tracé : rempli de papier par défaut. */
  path(d: string, attrs = ''): this {
    this.out.push(`<path d="${d}"${attrs ? ' ' + attrs : ''}/>`);
    return this;
  }

  /** Trait seul (sans remplissage), plus fin si `thin`. */
  line(d: string, thin = false, extra = ''): this {
    return this.path(d, `fill="none"${thin ? ` stroke-width="${f(this.sw * 0.6)}"` : ''}${extra ? ' ' + extra : ''}`);
  }

  /** Aplat léger à l'encre (fosse, braises), sans trait. */
  tone(d: string, opacity = TONE): this {
    return this.path(d, `fill="${this.ink}" fill-opacity="${opacity}" stroke="none"`);
  }

  circle(u: number, v: number, r: number, attrs = ''): this {
    const [X, Y] = this.map(u, v);
    const j = this.jit() / 2, k = this.jit() / 2;
    this.out.push(`<circle cx="${f(X + j)}" cy="${f(Y + k)}" r="${f(r)}"${attrs ? ' ' + attrs : ''}/>`);
    return this;
  }

  ellipse(u: number, v: number, ru: number, rv: number, attrs = ''): this {
    const [X, Y] = this.map(u, v);
    const turned = this.p.rot === 90 || this.p.rot === 270;
    const [rx, ry] = turned ? [rv, ru] : [ru, rv];
    const j = this.jit() / 2, k = this.jit() / 2;
    this.out.push(`<ellipse cx="${f(X + j)}" cy="${f(Y + k)}" rx="${f(rx)}" ry="${f(ry)}"${attrs ? ' ' + attrs : ''}/>`);
    return this;
  }

  /** Point plein à l'encre. */
  dot(u: number, v: number, r: number): this {
    return this.circle(u, v, r, `fill="${this.ink}" stroke="none"`);
  }

  /** Éclairage allumé (avec sa flamme) : vrai sauf `lit: false` (spec lieux et états §11 point 1). */
  get lit(): boolean {
    return this.p.lit !== false;
  }

  thin(): string {
    return `stroke-width="${f(this.sw * 0.6)}"`;
  }

  toString(): string {
    return `<g fill="${this.paper}" stroke="${this.ink}" stroke-width="${f(this.sw)}" stroke-linejoin="round" stroke-linecap="round">`
      + this.out.join('') + '</g>';
  }
}

const draw = (body: (s: Pen) => void): PropDraw => (p, ink, paper, stroke, rng) => {
  const s = new Pen(p, ink, paper, stroke, rng);
  body(s);
  return s.toString();
};

/** Tas de pièces : bord pointillé, pièces en tournesol (déterministe), rayon `R` autour de `(cu, cv)`. */
function coinHeap(s: Pen, cu: number, cv: number, R: number, n: number): void {
  s.ellipse(cu, cv, R, R * 0.85, `fill="${s.ink}" fill-opacity="0.12" stroke-dasharray="0.15 0.09"`);
  for (let i = 0; i < n; i++) {
    const r = R * 0.82 * Math.sqrt((i + 0.5) / n), a = i * 2.39996;
    s.circle(cu + r * Math.cos(a), cv + r * Math.sin(a) * 0.85, 0.1, s.thin());
  }
}

/** Os : trait épais, deux nœuds pleins à chaque bout. */
function bone(s: Pen, a: Pt, b: Pt): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
  const nx = (-dy / l) * 0.045, ny = (dx / l) * 0.045;
  s.line(s.poly([a, b], false), false, `stroke-width="${f(s.sw * 1.4)}"`);
  for (const [u, v] of [a, b]) {
    s.dot(u + nx, v + ny, 0.05);
    s.dot(u - nx, v - ny, 0.05);
  }
}

/** Rayons d'une brûlure (fixes : la forme varie avec la rotation et le décalage des styles encrés). */
const SCORCH_R = [0.92, 0.7, 0.85, 0.62, 0.9, 0.78, 0.6, 0.88, 0.72, 0.82, 0.66];

/** Pierres d'un tas de gravats (1 case, mur en v = 0) : grosses contre le mur, plus petites devant. */
const RUBBLE_STONES: readonly (readonly Pt[])[] = [
  [[0.06, 0.08], [0.38, 0.06], [0.46, 0.3], [0.3, 0.46], [0.08, 0.4]],
  [[0.5, 0.06], [0.84, 0.1], [0.92, 0.36], [0.66, 0.44], [0.48, 0.3]],
  [[0.32, 0.5], [0.54, 0.44], [0.64, 0.64], [0.44, 0.74], [0.28, 0.64]],
  [[0.68, 0.5], [0.88, 0.46], [0.92, 0.66], [0.72, 0.7]],
  [[0.1, 0.5], [0.24, 0.5], [0.24, 0.62], [0.1, 0.64]],
];

/** Arc de cercle en polyligne, de `a0` à `a1` radians. */
function arcPts(cu: number, cv: number, r: number, a0: number, a1: number, n = 8): Pt[] {
  return Array.from({ length: n + 1 }, (_, i): Pt => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cu + Math.cos(a) * r, cv + Math.sin(a) * r];
  });
}

/** Point à l'angle `a` (radians) et au rayon `r` autour de `(cu, cv)`. */
const polar = (cu: number, cv: number, r: number, a: number): Pt => [cu + Math.cos(a) * r, cv + Math.sin(a) * r];

/** Étoile à `n` branches (flamme vue de dessus) : rayons alternés `r1` et `r2`. */
function starPts(cu: number, cv: number, r1: number, r2: number, n: number, a0 = -Math.PI / 2): Pt[] {
  return Array.from({ length: 2 * n }, (_, i) => polar(cu, cv, i % 2 ? r2 : r1, a0 + (i * Math.PI) / n));
}

/** Rectangle `w × h` centré en `(cu, cv)`, tourné de `a` radians. */
function turnedRect(cu: number, cv: number, w: number, h: number, a: number): Pt[] {
  const c = Math.cos(a), sn = Math.sin(a);
  return ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as const)
    .map(([x, y]): Pt => [cu + x * c - y * sn, cv + x * sn + y * c]);
}

/** Festons d'un couchage en fourrure (fixes ; la forme varie avec la rotation et le décalage des styles encrés). */
const FUR_R = [1, 0.92, 1.04, 0.94, 1.02, 0.9, 1, 0.95, 1.03, 0.91, 1.01, 0.93, 1.04, 0.92];

/** Flamme : étoile pleine à l'encre légère sur un aplat de braises. */
function flame(s: Pen, cu: number, cv: number, r: number): void {
  s.path(s.poly(starPts(cu, cv, r, r * 0.45, 5)), `fill="${s.ink}" fill-opacity="0.55" ${s.thin()}`);
}

/** Rayons du gouffre : bord irrégulier (fixe ; la forme varie avec la rotation et le décalage des styles encrés). */
const CHASM_R = [0.78, 0.62, 0.74, 0.84, 0.66, 0.8, 0.58, 0.72, 0.86, 0.7, 0.6, 0.76, 0.82, 0.64];

/** Décalage des lobes de l'arbre (fixes ; la forme varie avec la rotation et le décalage des styles encrés). */
const TREE_LOBES = [0.02, -0.02, 0.01, 0.03, -0.03, 0, 0.02, -0.01, 0.03, -0.02];

/** Éclat de cristal : losange allongé de `(cu, cv)` vers l'angle `a`, arête médiane. */
function shard(s: Pen, cu: number, cv: number, len: number, wid: number, a: number): void {
  const base = polar(cu, cv, 0.02, a), tip = polar(cu, cv, len, a);
  const mid = polar(cu, cv, len * 0.62, a);
  const n: Pt = [-Math.sin(a) * wid, Math.cos(a) * wid];
  const left: Pt = [mid[0] + n[0], mid[1] + n[1]], right: Pt = [mid[0] - n[0], mid[1] - n[1]];
  s.path(s.poly([base, left, tip, right]));
  s.tone(s.poly([base, right, tip]), 0.3);
  s.line(s.poly([base, tip], false), true);
}

/** Pépites d'un tas de minerai débordant (1 case, sur toute l'empreinte). */
const ORE_FULL: readonly (readonly Pt[])[] = [
  [[0.3, 0.24], [0.48, 0.18], [0.54, 0.36], [0.36, 0.42]],
  [[0.58, 0.22], [0.74, 0.3], [0.68, 0.44], [0.56, 0.38]],
  [[0.12, 0.48], [0.28, 0.42], [0.34, 0.6], [0.16, 0.64]],
  [[0.38, 0.46], [0.56, 0.42], [0.6, 0.6], [0.44, 0.66], [0.36, 0.58]],
  [[0.64, 0.5], [0.84, 0.5], [0.8, 0.66], [0.66, 0.64]],
  [[0.2, 0.7], [0.38, 0.72], [0.32, 0.88], [0.18, 0.84]],
  [[0.44, 0.72], [0.62, 0.7], [0.6, 0.88], [0.46, 0.9]],
  [[0.68, 0.72], [0.86, 0.74], [0.8, 0.88]],
];

/** Pépites d'un reste de minerai : quelques-unes au milieu de la case. */
const ORE_REMNANT: readonly (readonly Pt[])[] = [
  [[0.4, 0.5], [0.52, 0.46], [0.54, 0.58], [0.42, 0.6]],
  [[0.58, 0.56], [0.68, 0.6], [0.6, 0.68]],
  [[0.34, 0.64], [0.44, 0.66], [0.38, 0.72]],
];

/** Coque vue du dessus, sur chevalets ou avec bancs de nage. */
function hull(s: Pen, dry: boolean): void {
  const { W: w, H: h } = s;
  if (dry) for (const x of [0.26, 0.53, 0.77]) s.path(s.rectD(w * x, 0.07, 0.12, h - 0.14));
  const bow = s.pt(0.08, h / 2);
  s.path('M' + bow + 'Q' + s.pt(w * 0.48, 0.04) + ' ' + s.pt(w - 0.1, h * 0.29)
    + 'L' + s.pt(w - 0.1, h * 0.71) + 'Q' + s.pt(w * 0.48, h - 0.04) + ' ' + bow + 'Z');
  if (dry) {
    for (const v of [0.27, 0.5, 0.73]) s.line('M' + bow + 'Q' + s.pt(w / 2, h * v) + ' ' + s.pt(w - 0.15, h * (0.25 + 0.5 * v)), true);
  } else {
    for (const x of [0.43, 0.7]) s.path(s.rectD(w * x, h * 0.31, 0.13, h * 0.38));
  }
}

/** Voilier imprimé sur les tracts et cousu sur le pavillon. */
function flotillaEmblem(s: Pen, x: number, y: number, size: number): void {
  s.path(s.poly([[x, y], [x + size * 0.5, y - size * 0.64], [x + size * 0.5, y]]));
  s.path(s.poly([[x + size * 0.6, y], [x + size * 0.6, y - size], [x + size, y]]));
  s.line(s.poly([[x, y + 0.06], [x + size * 0.2, y + 0.15], [x + size * 0.83, y + 0.14], [x + size, y + 0.06]], false));
}

function printPress(s: Pen): void {
  const { W: w, H: h } = s;
  s.path(s.rectD(0.08, 0.09, w * 0.75, h - 0.18));
  s.path(s.rectD(w * 0.19, h * 0.25, w * 0.49, h * 0.5));
  s.line(s.poly([[w * 0.42, h * 0.53], [w * 0.91, h * 0.16]], false));
  s.circle(w * 0.42, h * 0.53, w * 0.07).dot(w * 0.91, h * 0.16, 0.055);
}

function chart(s: Pen, x: number, y: number, w: number, h: number): void {
  s.path(s.rectD(x, y, w, h));
  s.line(s.poly([[x + w * 0.12, y], [x + w * 0.34, y + h * 0.35], [x + w * 0.28, y + h * 0.48], [x + w * 0.4, y + h * 0.62], [x + w * 0.34, y + h]], false), true);
  s.line(s.poly([[x + w * 0.63, y + h * 0.25], [x + w * 0.78, y + h * 0.47], [x + w * 0.53, y + h * 0.73]], false), true, 'stroke-dasharray="0.08 0.05"');
}

/** Le réduit est adossé au mur. Le râtelier en masque l’entrée sur les cartes joueurs. */
function falseRack(s: Pen, reveal: boolean): void {
  const back = s.rectD(0.07, 0.07, 2.86, 1.32);
  s.path(back);
  if (reveal) {
    for (const x of [0.25, 1.7]) {
      s.path(s.rectD(x, 0.26, 0.85, 0.54));
      s.line(s.rectD(x + 0.34, 0.28, 0.14, 0.5), true);
    }
    s.path(s.poly([[0.08, 1.43], [2.28, 0.83], [2.39, 1.22], [0.18, 1.88]]));
  } else {
    for (let x = 0.17; x < 2.55; x += 0.3) s.line(s.poly([[x, 1.27], [x + 0.35, 0.19]], false), true);
    s.path(s.rectD(0.07, 1.38, 2.86, 0.54));
    for (const x of [0.78, 1.49, 2.2]) s.line(s.poly([[x, 1.39], [x, 1.89]], false));
  }
}

export const REVEALED_RACK = draw(s => falseRack(s, true));

export const SYMBOLS: Record<PropId, PropDraw> = {
  'cargo-bale': draw(s => {
    s.path(s.chamferD(0.07, 0.1, 1.86, 0.8, 0.12));
    for (const x of [0.47, 1.47]) s.path(s.rectD(x, 0.11, 0.07, 0.78));
  }),
  'moored-boat': draw(s => hull(s, false)),
  'moored-boat-small': draw(s => hull(s, false)),
  'careened-hull': draw(s => hull(s, true)),
  'small-hull': draw(s => hull(s, true)),
  bollard: draw(s => {
    s.path(s.rectD(0.18, 0.26, 0.64, 0.48));
    s.circle(0.5, 0.5, 0.16);
    s.line(s.poly([[0.3, 0.42], [0.7, 0.42], [0.7, 0.58], [0.3, 0.58]]), true);
  }),
  'dock-crane': draw(s => {
    s.path(s.rectD(0.1, 0.43, 0.48, 0.47)).circle(0.35, 0.64, 0.16);
    s.path(s.poly([[0.29, 0.6], [0.84, 0.1], [0.93, 0.19], [0.4, 0.7]]));
    s.line(s.poly([[0.87, 0.2], [0.88, 0.5], [0.95, 0.45]], false));
  }),
  sail: draw(s => {
    s.path(s.poly([[0.12, 2.86], [0.96, 0.12], [3.89, 2.54]]));
    for (const [x, y, end] of [[0.55, 1.52, 2.56], [0.37, 2.12, 3.28]] as const)
      s.line(s.poly([[x, y], [end, y + 0.04]], false), true, 'stroke-dasharray="0.12 0.07"');
    s.line(s.rectD(0.85, 1.64, 0.48, 0.3), true);
  }),
  pennant: draw(s => {
    s.path(s.rectD(0.07, 0.09, 1.86, 0.82));
    flotillaEmblem(s, 0.69, 0.65, 0.49);
  }),
  'pennant-small': draw(s => {
    s.path(s.poly([[0.13, 0.22], [0.86, 0.22], [0.7, 0.5], [0.86, 0.79], [0.13, 0.79]]));
    flotillaEmblem(s, 0.27, 0.58, 0.3);
  }),
  'cloth-roll': draw(s => {
    s.path(s.rectD(0.19, 0.24, 1.71, 0.54)).ellipse(0.2, 0.51, 0.12, 0.27);
    s.line(s.rectD(0.92, 0.25, 0.1, 0.51), true);
  }),
  'printing-press': draw(printPress),
  'hand-press': draw(printPress),
  'type-case': draw(s => {
    s.path(s.rectD(0.08, 0.09, 1.84, 0.82));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) s.line(s.rectD(0.12 + i * 0.295, 0.14 + j * 0.37, 0.28, 0.34), true);
  }),
  'ration-table': draw(s => {
    s.path(s.rectD(0.06, 0.08, 1.88, 0.84));
    s.path(s.rectD(0.19, 0.21, 0.46, 0.56));
    for (const x of [1.01, 1.51]) s.circle(x, 0.5, 0.18).circle(x, 0.5, 0.12, s.thin());
  }),
  'leaflet-table': draw(s => {
    s.path(s.rectD(0.06, 0.08, 1.88, 0.84));
    for (const x of [0.19, 0.78, 1.35]) {
      s.path(s.rectD(x, 0.18, 0.43, 0.64));
      flotillaEmblem(s, x + 0.06, 0.55, 0.29);
    }
  }),
  'leaflet-table-small': draw(s => {
    s.path(s.rectD(0.1, 0.12, 0.8, 0.76));
    s.path(s.rectD(0.23, 0.22, 0.52, 0.53));
    flotillaEmblem(s, 0.31, 0.56, 0.31);
  }),
  'ship-ribs': draw(s => {
    for (const x of [0.1, 1.03]) s.line('M' + s.pt(x, 0.16) + 'Q' + s.pt(x + 0.08, 0.67) + ' ' + s.pt(x + 0.41, 0.86) + 'Q' + s.pt(x + 0.74, 0.64) + ' ' + s.pt(x + 0.83, 0.16));
  }),
  'council-chart': draw(s => {
    for (const y of [0.12, 2.49]) for (const x of [0.25, 1.93]) s.path(s.rectD(x, y, 1.47, 0.36));
    s.path(s.rectD(3.57, 0.67, 0.31, 1.65));
    chart(s, 0.88, 0.93, 1.95, 1.12);
  }),
  chart: draw(s => chart(s, 0.09, 0.09, 1.82, 0.82)),
  'ballot-box': draw(s => {
    s.path(s.rectD(0.13, 0.19, 0.74, 0.62)).line(s.rectD(0.33, 0.43, 0.34, 0.07), true);
  }),
  'false-rack': draw(s => falseRack(s, false)),
  'slid-rack': draw(s => {
    s.path(s.rectD(0.13, 0.1, 0.66, 1.8));
    for (const y of [0.42, 0.87, 1.32, 1.65]) s.line(s.poly([[0.15, y], [0.77, y]], false), true);
  }),
  altar: draw((s) => {
    s.path(s.rectD(0.1, 0.18, 1.8, 0.7));
    s.line(s.rectD(0.22, 0.3, 1.56, 0.46), true);
    s.circle(1, 0.53, 0.11);
    s.dot(0.4, 0.53, 0.06).dot(1.6, 0.53, 0.06);
  }),
  anvil: draw((s) => {
    // silhouette d'enclume, bigorne à gauche
    s.path(s.poly([
      [0.06, 0.3], [0.92, 0.3], [0.92, 0.46], [0.68, 0.46], [0.62, 0.6], [0.76, 0.72], [0.76, 0.82],
      [0.26, 0.82], [0.26, 0.72], [0.4, 0.6], [0.36, 0.46], [0.22, 0.46],
    ]), `fill="${s.ink}" fill-opacity="0.75"`);
  }),
  barrel: draw((s) => {
    s.circle(0.5, 0.5, 0.36);
    s.circle(0.5, 0.5, 0.26, s.thin());
    s.line(s.poly([[0.41, 0.26], [0.41, 0.74]], false), true);
    s.line(s.poly([[0.59, 0.26], [0.59, 0.74]], false), true);
  }),
  bedroll: draw((s) => {
    s.path(s.chamferD(0.15, 0.18, 0.7, 1.72, 0.1));
    s.tone(s.rectD(0.18, 0.9, 0.64, 0.96), 0.15);
    s.line(s.poly([[0.15, 0.9], [0.85, 0.9]], false));
    s.line(s.rectD(0.26, 0.28, 0.48, 0.28), true);
  }),
  bones: draw((s) => {
    bone(s, [0.18, 0.4], [0.82, 0.6]);
    bone(s, [0.34, 0.8], [0.6, 0.24]);
  }),
  candles: draw((s) => {
    for (const [u, v] of [[0.3, 0.34], [0.68, 0.38], [0.46, 0.7]] as const) {
      s.circle(u, v, 0.11);
      // allumée : flamme pleine ; éteinte : mèche seule
      if (s.lit) s.dot(u, v, 0.045);
      else s.dot(u, v, 0.02);
    }
  }),
  carcass: draw((s) => {
    s.line(s.poly([[0.38, 0.5], [1.86, 0.5]], false), false, `stroke-width="${f(s.sw * 1.3)}"`);
    for (const u of [0.66, 0.88, 1.1, 1.32]) {
      s.line(`M${s.pt(u, 0.5)}Q${s.pt(u + 0.04, 0.14)} ${s.pt(u + 0.18, 0.2)}`);
      s.line(`M${s.pt(u, 0.5)}Q${s.pt(u + 0.04, 0.86)} ${s.pt(u + 0.18, 0.8)}`);
    }
    s.ellipse(0.24, 0.5, 0.18, 0.14);
    s.dot(0.2, 0.44, 0.04).dot(0.2, 0.56, 0.04);
  }),
  'cell-bars': draw((s) => {
    s.path(s.rectD(0.08, 0.16, 1.84, 1.76), `fill="${s.ink}" fill-opacity="0.08"`);
    for (let u = 0.38; u < 1.9; u += 0.3) s.line(s.poly([[u, 0.16], [u, 1.92]], false));
    s.line(s.poly([[0.08, 1.04], [1.92, 1.04]], false), true);
  }),
  'cell-bars-small': draw(s => {
    s.path(s.rectD(0.08, 0.12, 0.84, 0.76), `fill="${s.ink}" fill-opacity="0.08"`);
    for (const u of [0.29, 0.5, 0.71]) s.line(s.poly([[u, 0.12], [u, 0.88]], false));
    s.line(s.poly([[0.08, 0.5], [0.92, 0.5]], false), true);
  }),
  chains: draw((s) => {
    for (const u of [0.3, 0.7]) {
      s.circle(u, 0.2, 0.06);
      for (let k = 0; k < 3; k++) {
        const v = 0.34 + k * 0.17;
        if (k % 2 === 0) s.ellipse(u, v, 0.06, 0.09, `fill="none"`);
        else s.line(s.poly([[u, v - 0.09], [u, v + 0.09]], false));
      }
      s.circle(u, 0.86, 0.08, `fill="none"`);
    }
  }),
  chest: draw((s) => {
    s.path(s.rectD(0.12, 0.22, 0.76, 0.6));
    s.line(s.poly([[0.12, 0.42], [0.88, 0.42]], false), true);
    s.line(s.poly([[0.3, 0.22], [0.3, 0.82]], false), true);
    s.line(s.poly([[0.7, 0.22], [0.7, 0.82]], false), true);
    s.path(s.rectD(0.43, 0.36, 0.14, 0.14), `fill="${s.ink}" stroke="none"`);
  }),
  coffin: draw((s) => {
    s.path(s.poly([[0.32, 0.18], [0.68, 0.18], [0.86, 0.6], [0.7, 1.9], [0.3, 1.9], [0.14, 0.6]]));
    s.line(s.poly([[0.5, 0.45], [0.5, 1.05]], false), true);
    s.line(s.poly([[0.36, 0.64], [0.64, 0.64]], false), true);
  }),
  'coffin-niche': draw(s => {
    s.path(s.chamferD(0.18, 0.08, 0.64, 0.84, 0.15));
    s.line(s.poly([[0.5, 0.33], [0.5, 0.67]], false), true);
    s.line(s.poly([[0.36, 0.44], [0.64, 0.44]], false), true);
  }),
  coins: draw((s) => coinHeap(s, 1, 1, 0.82, 24)),
  'coin-pile': draw((s) => coinHeap(s, 0.5, 0.5, 0.4, 7)),
  crate: draw((s) => {
    s.path(s.rectD(0.14, 0.14, 0.72, 0.72));
    s.line(s.rectD(0.24, 0.24, 0.52, 0.52), true);
    s.line(s.poly([[0.24, 0.24], [0.76, 0.76]], false) + s.poly([[0.76, 0.24], [0.24, 0.76]], false), true);
  }),
  eggs: draw((s) => {
    s.circle(0.5, 0.52, 0.42, `fill="${s.ink}" fill-opacity="0.1" stroke-dasharray="0.1 0.07"`);
    s.ellipse(0.36, 0.42, 0.13, 0.17);
    s.ellipse(0.64, 0.44, 0.13, 0.17);
    s.ellipse(0.5, 0.68, 0.13, 0.17);
  }),
  forge: draw((s) => {
    s.path(s.rectD(0.08, 0.16, 1.84, 0.76), `stroke-width="${f(s.sw * 1.4)}"`);
    const pit = s.chamferD(0.42, 0.3, 1.16, 0.48, 0.12);
    s.path(pit).tone(pit, 0.3);
    s.line(s.poly([[0.56, 0.7], [0.7, 0.42], [0.84, 0.64], [1, 0.36], [1.16, 0.64], [1.3, 0.42], [1.44, 0.7]], false));
  }),
  grate: draw((s) => {
    const hole = s.rectD(0.15, 0.15, 0.7, 0.7);
    s.path(hole).tone(hole, 0.3);
    for (const u of [0.32, 0.5, 0.68]) s.line(s.poly([[u, 0.15], [u, 0.85]], false));
  }),
  refuse: draw((s) => {
    s.tone(s.blobD([[0.2, 0.3], [0.5, 0.14], [0.82, 0.28], [0.86, 0.66], [0.56, 0.86], [0.18, 0.72]]), 0.18);
    s.line(s.poly([[0.28, 0.4], [0.46, 0.34]], false));
    s.line(s.poly([[0.6, 0.62], [0.74, 0.48]], false));
    s.circle(0.4, 0.62, 0.08);
    s.path(s.poly([[0.58, 0.24], [0.7, 0.3], [0.62, 0.4]]));
  }),
  sarcophagus: draw((s) => {
    s.path(s.chamferD(0.1, 0.16, 0.8, 1.76, 0.12));
    s.line(s.chamferD(0.22, 0.28, 0.56, 1.52, 0.08), true);
    s.line(s.poly([[0.5, 0.5], [0.5, 1.42]], false));
    s.line(s.poly([[0.32, 0.78], [0.68, 0.78]], false));
  }),
  scorch: draw((s) => {
    const pts = (k: number): Pt[] => SCORCH_R.map((r, i) => {
      const a = (i / SCORCH_R.length) * 2 * Math.PI;
      return [1 + Math.cos(a) * r * k, 1 + Math.sin(a) * r * k];
    });
    s.tone(s.blobD(pts(1)), 0.16);
    s.tone(s.blobD(pts(0.55)), 0.16);
  }),
  shelf: draw((s) => {
    s.path(s.rectD(0.08, 0.16, 1.84, 0.44));
    s.line(s.poly([[0.7, 0.16], [0.7, 0.6]], false), true);
    s.line(s.poly([[1.3, 0.16], [1.3, 0.6]], false), true);
    for (const u of [0.3, 0.5, 1, 1.52, 1.72]) s.circle(u, 0.38, 0.08, s.thin());
  }),
  skull: draw((s) => {
    s.path(s.rectD(0.37, 0.58, 0.26, 0.2));
    s.circle(0.5, 0.44, 0.23);
    s.dot(0.41, 0.46, 0.06).dot(0.59, 0.46, 0.06);
  }),
  statue: draw((s) => {
    s.path(s.rectD(0.14, 0.18, 0.72, 0.72));
    s.circle(0.5, 0.54, 0.25);
    s.dot(0.5, 0.54, 0.09);
  }),
  table: draw((s) => {
    s.path(s.rectD(0.08, 0.18, 2.84, 0.68));
    s.line(s.poly([[0.08, 0.52], [2.92, 0.52]], false), true);
  }),
  'table-small': draw(s => {
    s.path(s.rectD(0.12, 0.19, 0.76, 0.62));
    s.line(s.poly([[0.36, 0.28], [0.36, 0.72]], false), true);
    s.line(s.poly([[0.64, 0.28], [0.64, 0.72]], false), true);
  }),
  'table-benches': draw((s) => {
    s.path(s.rectD(0.35, 0.42, 2.3, 0.32));
    s.path(s.rectD(0.15, 1.06, 2.7, 0.88));
    s.line(s.poly([[0.15, 1.5], [2.85, 1.5]], false), true);
    s.path(s.rectD(0.35, 2.26, 2.3, 0.32));
  }),
  throne: draw((s) => {
    s.path(s.poly([[0.1, 0.2], [0.5, 0.14], [0.9, 0.2], [0.9, 0.38], [0.1, 0.38]]));
    s.path(s.rectD(0.14, 0.38, 0.14, 0.5));
    s.path(s.rectD(0.72, 0.38, 0.14, 0.5));
    const seat = s.rectD(0.28, 0.38, 0.44, 0.44);
    s.path(seat).tone(seat, 0.15);
  }),
  urn: draw((s) => {
    s.circle(0.5, 0.5, 0.27);
    s.circle(0.5, 0.5, 0.12, `fill="${s.ink}" fill-opacity="${TONE}"`);
  }),
  valve: draw((s) => {
    s.path(s.rectD(0.42, 0, 0.16, 0.3));
    s.circle(0.5, 0.56, 0.28, `fill="none"`);
    s.line(s.poly([[0.22, 0.56], [0.78, 0.56]], false) + s.poly([[0.5, 0.28], [0.5, 0.84]], false), true);
    s.dot(0.5, 0.56, 0.07);
  }),
  // état À l'abandon (spec §6.3) : gravats contre le mur (v = 0) et variantes brisées
  rubble: draw((s) => {
    s.tone(s.blobD([[0.04, 0.04], [0.96, 0.04], [0.96, 0.6], [0.7, 0.86], [0.3, 0.84], [0.04, 0.6]]), 0.12);
    for (const st of RUBBLE_STONES) s.path(s.poly(st));
    s.line(s.poly([[0.2, 0.14], [0.26, 0.28]], false), true);
    s.line(s.poly([[0.68, 0.16], [0.72, 0.3]], false), true);
    s.dot(0.2, 0.76, 0.045).dot(0.56, 0.86, 0.045).dot(0.84, 0.8, 0.045);
  }),
  'barrel-broken': draw((s) => {
    s.line(s.poly(arcPts(0.5, 0.5, 0.36, 0.9, 5.4), false));
    s.line(s.poly(arcPts(0.5, 0.5, 0.26, 1.1, 5.2, 6), false), true);
    s.path(s.poly([[0.62, 0.78], [0.9, 0.6], [0.94, 0.68], [0.66, 0.86]]));
    s.path(s.poly([[0.5, 0.92], [0.82, 0.9], [0.82, 0.98], [0.5, 0.99]]));
  }),
  'crate-broken': draw((s) => {
    s.path(s.poly([[0.14, 0.14], [0.86, 0.14], [0.86, 0.46], [0.7, 0.56], [0.56, 0.86], [0.14, 0.86]]));
    s.line(s.poly([[0.24, 0.24], [0.62, 0.62]], false), true);
    s.line(s.poly([[0.76, 0.24], [0.24, 0.76]], false), true);
    s.path(s.poly([[0.68, 0.68], [0.92, 0.82], [0.88, 0.9], [0.64, 0.76]]));
  }),
  'statue-broken': draw((s) => {
    s.path(s.rectD(0.14, 0.18, 0.72, 0.72));
    s.path(s.poly([[0.32, 0.6], [0.4, 0.4], [0.52, 0.48], [0.62, 0.36], [0.7, 0.6], [0.6, 0.76], [0.4, 0.76]]));
    s.circle(0.74, 0.76, 0.1);
    s.line(s.poly([[0.2, 0.3], [0.3, 0.42], [0.26, 0.52]], false), true);
  }),
  'table-broken': draw((s) => {
    s.path(s.poly([[0.08, 0.18], [1.36, 0.18], [1.24, 0.42], [1.4, 0.62], [1.3, 0.86], [0.08, 0.86]]));
    s.path(s.poly([[1.62, 0.3], [2.9, 0.14], [2.98, 0.8], [1.7, 0.96], [1.58, 0.74], [1.72, 0.54]]));
    s.line(s.poly([[0.08, 0.52], [1.3, 0.52]], false), true);
  }),
  'urn-broken': draw((s) => {
    s.tone(s.blobD([[0.3, 0.36], [0.6, 0.28], [0.76, 0.5], [0.6, 0.74], [0.32, 0.68]]), 0.15);
    s.line(s.poly(arcPts(0.46, 0.5, 0.27, 2.2, 4.4, 5), false));
    s.path(s.poly([[0.62, 0.22], [0.82, 0.3], [0.7, 0.4]]));
    s.path(s.poly([[0.66, 0.66], [0.86, 0.7], [0.72, 0.84]]));
  }),
  // stocks pleins (« débordants ») et restes (spec lieux et états §7 et §11 point 6), à l'empreinte de l'objet
  'ore-full': draw((s) => {
    s.tone(s.blobD([[0.04, 0.66], [0.12, 0.26], [0.42, 0.08], [0.78, 0.14], [0.96, 0.48], [0.88, 0.86], [0.5, 0.96], [0.14, 0.92]]), 0.16);
    for (const n of ORE_FULL) s.path(s.poly(n), `fill="${s.ink}"`);
    s.path(s.poly(starPts(0.84, 0.16, 0.13, 0.04, 4)), `${s.thin()}`);
    s.path(s.poly(starPts(0.16, 0.2, 0.09, 0.03, 4)), `${s.thin()}`);
  }),
  'ore-remnant': draw((s) => {
    s.tone(s.blobD([[0.3, 0.6], [0.4, 0.42], [0.6, 0.4], [0.72, 0.58], [0.6, 0.74], [0.38, 0.74]]), 0.1);
    for (const n of ORE_REMNANT) s.path(s.poly(n), `fill="${s.ink}"`);
  }),
  'coins-full': draw((s) => {
    coinHeap(s, 1, 1, 0.92, 34);
    for (let i = 0; i < 9; i++) {
      const r = 0.36 * Math.sqrt((i + 0.5) / 9), a = i * 2.39996 + 1;
      s.circle(1 + r * Math.cos(a), 0.96 + r * Math.sin(a) * 0.85, 0.1, s.thin());
    }
  }),
  'coins-remnant': draw((s) => {
    for (const [u, v] of [[0.5, 0.6], [0.66, 0.7], [1.3, 0.5], [1.12, 1.36], [0.7, 1.5], [1.5, 1.2]] as const) s.circle(u, v, 0.1, s.thin());
  }),
  'coin-pile-full': draw((s) => coinHeap(s, 0.5, 0.5, 0.46, 12)),
  'coin-pile-remnant': draw((s) => {
    s.circle(0.42, 0.46, 0.1, s.thin());
    s.circle(0.6, 0.6, 0.1, s.thin());
  }),
  'barrel-full': draw((s) => {
    s.circle(0.5, 0.5, 0.36);
    s.circle(0.5, 0.5, 0.26, `fill="${s.ink}" fill-opacity="0.35" ${s.thin()}`);
    for (const [u, v] of [[0.42, 0.42], [0.58, 0.46], [0.48, 0.6]] as const) s.circle(u, v, 0.07, s.thin());
  }),
  'barrel-remnant': draw((s) => {
    s.circle(0.5, 0.5, 0.36);
    s.circle(0.5, 0.5, 0.26, `fill="${s.ink}" fill-opacity="0.1" ${s.thin()}`);
    s.dot(0.58, 0.58, 0.04);
  }),
  'crate-full': draw((s) => {
    s.path(s.rectD(0.14, 0.14, 0.72, 0.72));
    s.path(s.rectD(0.24, 0.24, 0.52, 0.52), `fill="${s.ink}" fill-opacity="0.2" ${s.thin()}`);
    for (const [u, v] of [[0.37, 0.37], [0.63, 0.37], [0.37, 0.63], [0.63, 0.63], [0.5, 0.5]] as const) s.circle(u, v, 0.11, s.thin());
  }),
  'crate-remnant': draw((s) => {
    s.path(s.rectD(0.14, 0.14, 0.72, 0.72));
    s.path(s.rectD(0.24, 0.24, 0.52, 0.52), `fill="${s.ink}" fill-opacity="0.12" ${s.thin()}`);
    s.line(s.poly([[0.24, 0.5], [0.76, 0.5]], false), true);
  }),
  'chest-full': draw((s) => {
    // couvercle ouvert, rabattu contre le mur ; coffre plein de pièces
    s.path(s.rectD(0.12, 0.06, 0.76, 0.16));
    s.path(s.rectD(0.12, 0.26, 0.76, 0.6));
    s.path(s.rectD(0.2, 0.34, 0.6, 0.44), `fill="${s.ink}" fill-opacity="0.2" ${s.thin()}`);
    for (const [u, v] of [[0.32, 0.46], [0.5, 0.44], [0.68, 0.46], [0.4, 0.64], [0.6, 0.64]] as const) s.circle(u, v, 0.09, s.thin());
  }),
  'chest-remnant': draw((s) => {
    s.path(s.rectD(0.12, 0.06, 0.76, 0.16));
    s.path(s.rectD(0.12, 0.26, 0.76, 0.6));
    s.path(s.rectD(0.2, 0.34, 0.6, 0.44), `fill="${s.ink}" fill-opacity="0.12" ${s.thin()}`);
    s.circle(0.62, 0.66, 0.07, s.thin());
  }),
  'urn-full': draw((s) => {
    s.circle(0.5, 0.5, 0.27);
    s.circle(0.5, 0.5, 0.17, s.thin());
    s.dot(0.5, 0.5, 0.06);
  }),
  'urn-remnant': draw((s) => {
    s.circle(0.5, 0.5, 0.27);
    s.circle(0.5, 0.5, 0.17, `fill="${s.ink}" fill-opacity="0.4" ${s.thin()}`);
    s.line(s.poly([[0.68, 0.32], [0.74, 0.42], [0.7, 0.5]], false), true);
  }),
  'weapon-rack': draw((s) => {
    s.path(s.rectD(0.1, 0.16, 1.8, 0.18));
    // épée
    s.line(s.poly([[0.42, 0.34], [0.42, 0.9]], false));
    s.line(s.poly([[0.28, 0.46], [0.56, 0.46]], false));
    // lance
    s.line(s.poly([[1, 0.34], [1, 0.7]], false));
    s.path(s.poly([[1, 0.66], [1.1, 0.78], [1, 0.92], [0.9, 0.78]]));
    // hache
    s.line(s.poly([[1.52, 0.34], [1.52, 0.92]], false));
    s.path(`M${s.pt(1.52, 0.48)}L${s.pt(1.76, 0.4)}Q${s.pt(1.88, 0.6)} ${s.pt(1.76, 0.8)}L${s.pt(1.52, 0.72)}Z`);
  }),
  // objets de l'étape 5b (spec 5b §5)
  'torture-rack': draw((s) => {
    s.path(s.rectD(0.2, 0.14, 0.6, 1.72));
    for (const v of [0.7, 0.9, 1.1, 1.3]) s.line(s.poly([[0.2, v], [0.8, v]], false), true);
    // cordes tendues entre les deux treuils
    for (const u of [0.38, 0.62]) {
      s.line(s.poly([[u, 0.36], [u, 0.6]], false));
      s.line(s.poly([[u, 1.4], [u, 1.64]], false));
    }
    // treuils aux deux bouts, plus larges que le cadre
    for (const v of [0.2, 1.64]) s.path(s.rectD(0.06, v, 0.88, 0.16));
  }),
  brazier: draw((s) => {
    for (const a of [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]) {
      s.line(s.poly([polar(0.5, 0.5, 0.3, a), polar(0.5, 0.5, 0.42, a)], false));
      s.dot(...polar(0.5, 0.5, 0.42, a), 0.045);
    }
    s.circle(0.5, 0.5, 0.31);
    s.circle(0.5, 0.5, 0.22, `fill="${s.ink}" fill-opacity="0.2" ${s.thin()}`);
    if (s.lit) flame(s, 0.5, 0.5, 0.17);
  }),
  desk: draw((s) => {
    s.path(s.rectD(0.1, 0.14, 1.8, 0.56));
    // livre ouvert, encrier et plume, chandelle
    s.path(s.rectD(0.42, 0.26, 0.6, 0.34));
    s.line(s.poly([[0.72, 0.26], [0.72, 0.6]], false));
    for (const v of [0.36, 0.46]) {
      s.line(s.poly([[0.5, v], [0.64, v]], false), true);
      s.line(s.poly([[0.8, v], [0.94, v]], false), true);
    }
    s.circle(1.38, 0.42, 0.08, `fill="${s.ink}" fill-opacity="0.6"`);
    s.line(s.poly([[1.38, 0.42], [1.58, 0.24]], false));
    s.circle(1.72, 0.44, 0.09);
    s.dot(1.72, 0.44, 0.045);
    // tabouret devant le bureau
    s.path(s.rectD(0.84, 0.76, 0.32, 0.18));
  }),
  well: draw((s) => {
    s.circle(0.5, 0.5, 0.42, `stroke-width="${f(s.sw * 1.3)}"`);
    s.circle(0.5, 0.5, 0.26, `fill="${s.ink}" fill-opacity="0.55"`);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * 2 * Math.PI;
      s.line(s.poly([polar(0.5, 0.5, 0.26, a), polar(0.5, 0.5, 0.42, a)], false), true);
    }
  }),
  boulder: draw((s) => {
    const big: Pt[] = [[0.12, 0.36], [0.32, 0.14], [0.64, 0.12], [0.86, 0.34], [0.82, 0.66], [0.56, 0.8], [0.22, 0.72]];
    s.path(s.poly(big));
    s.tone(s.poly([[0.86, 0.34], [0.82, 0.66], [0.56, 0.8], [0.22, 0.72], [0.5, 0.56]]), 0.2);
    s.line(s.poly([[0.32, 0.14], [0.42, 0.34], [0.5, 0.56]], false), true);
    s.line(s.poly([[0.64, 0.12], [0.6, 0.34]], false), true);
    s.path(s.poly([[0.64, 0.78], [0.82, 0.72], [0.92, 0.86], [0.74, 0.92]]));
    s.path(s.poly([[0.1, 0.8], [0.22, 0.78], [0.26, 0.9], [0.12, 0.92]]));
  }),
  nest: draw((s) => {
    s.circle(1, 1, 0.86, `fill="${s.ink}" fill-opacity="0.12" stroke="none"`);
    s.circle(1, 1, 0.52, `fill="${s.paper}" ${s.thin()}`);
    // brindilles croisées tout autour
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * 2 * Math.PI;
      s.line(s.poly([polar(1, 1, 0.56, a), polar(1, 1, 0.84, a + 0.42)], false), i % 2 === 1);
    }
    s.ellipse(0.82, 0.88, 0.15, 0.19);
    s.ellipse(1.18, 0.9, 0.15, 0.19);
    s.ellipse(1, 1.2, 0.15, 0.19);
  }),
  'nest-small': draw(s => {
    s.ellipse(0.5, 0.53, 0.42, 0.33, `fill="${s.ink}" fill-opacity="0.12"`);
    for (let i = 0; i < 10; i++) {
      const a = i * 2 * Math.PI / 10;
      s.line(s.poly([polar(0.5, 0.53, 0.23, a), polar(0.5, 0.53, 0.34, a + 0.34)], false), true);
    }
    s.ellipse(0.41, 0.48, 0.09, 0.13).ellipse(0.61, 0.57, 0.09, 0.13);
  }),
  mushrooms: draw((s) => {
    // chapeaux vus de dessus, tachetés de papier
    const caps: [number, number, number][] = [[0.74, 0.28, 0.15], [0.26, 0.76, 0.14], [0.36, 0.36, 0.25], [0.68, 0.68, 0.21]];
    for (const [u, v, r] of caps) {
      s.circle(u, v, r, `fill="${s.ink}" fill-opacity="0.45"`);
      const spots: Pt[] = r > 0.2
        ? [[-0.5, -0.3], [0.35, -0.5], [0.4, 0.35], [-0.25, 0.5], [0, 0]]
        : [[-0.3, -0.3], [0.35, 0.3]];
      for (const [du, dv] of spots) s.circle(u + du * r, v + dv * r, 0.045, `fill="${s.paper}" stroke="none"`);
    }
  }),
  chasm: draw((s) => {
    const pts = CHASM_R.map((r, i) => polar(1, 1, r, (i / CHASM_R.length) * 2 * Math.PI));
    s.path(s.poly(pts), `fill="${s.ink}"`);
    // hachures du bord : la pente qui descend dans le trou
    for (let i = 0; i < CHASM_R.length; i++) {
      const a = (i / CHASM_R.length) * 2 * Math.PI;
      s.line(s.poly([polar(1, 1, CHASM_R[i]!, a), polar(1, 1, CHASM_R[i]! + 0.12, a)], false), true);
    }
  }),
  'chasm-small': draw(s => {
    const points = CHASM_R.map((r, i) => polar(0.5, 0.5, r * 0.45, i * 2 * Math.PI / CHASM_R.length));
    s.path(s.poly(points), `fill="${s.ink}"`);
    for (let i = 0; i < points.length; i++) {
      const a = i * 2 * Math.PI / points.length;
      s.line(s.poly([points[i]!, polar(0.5, 0.5, CHASM_R[i]! * 0.45 + 0.07, a)], false), true);
    }
  }),
  crystals: draw((s) => {
    shard(s, 0.5, 0.6, 0.52, 0.12, -Math.PI / 2 - 0.12);
    shard(s, 0.5, 0.6, 0.42, 0.11, -Math.PI / 2 + 0.95);
    shard(s, 0.5, 0.6, 0.44, 0.11, -Math.PI / 2 - 1.15);
    shard(s, 0.5, 0.6, 0.32, 0.1, Math.PI / 2 + 0.55);
    shard(s, 0.5, 0.6, 0.3, 0.09, Math.PI / 2 - 0.75);
  }),
  pew: draw((s) => {
    // dossier, puis planche du siège, flancs aux deux bouts
    s.path(s.rectD(0.12, 0.2, 2.76, 0.14), `fill="${s.ink}" fill-opacity="0.35"`);
    s.path(s.rectD(0.12, 0.34, 2.76, 0.38));
    s.path(s.rectD(0.06, 0.16, 0.1, 0.62));
    s.path(s.rectD(2.84, 0.16, 0.1, 0.62));
  }),
  bed: draw((s) => {
    s.path(s.rectD(0.12, 0.1, 0.76, 1.8));
    s.path(s.rectD(0.12, 0.1, 0.76, 0.1), `fill="${s.ink}" fill-opacity="0.35"`);
    s.path(s.chamferD(0.24, 0.28, 0.52, 0.28, 0.08));
    const blanket = s.rectD(0.12, 0.7, 0.76, 1.2);
    s.tone(blanket, 0.15);
    s.line(s.poly([[0.12, 0.7], [0.88, 0.7]], false));
    s.line(s.poly([[0.12, 0.84], [0.88, 0.84]], false), true);
  }),
  bookshelf: draw((s) => {
    s.path(s.rectD(0.08, 0.14, 1.84, 0.46));
    const books: [number, number][] = [
      [0.14, 0.26], [0.26, 0.36], [0.36, 0.5], [0.5, 0.6], [0.66, 0.8], [0.8, 0.92], [0.92, 1.04],
      [1.1, 1.22], [1.22, 1.36], [1.36, 1.46], [1.46, 1.6], [1.68, 1.78], [1.78, 1.88],
    ];
    books.forEach(([u0, u1], i) => {
      const d = s.rectD(u0, 0.2, u1 - u0, i % 3 === 1 ? 0.28 : 0.34);
      if (i % 2) s.path(d, `fill="${s.ink}" fill-opacity="0.4" ${s.thin()}`);
      else s.path(d, s.thin());
    });
  }),
  firepit: draw((s) => {
    s.circle(0.5, 0.5, 0.3, `fill="${s.ink}" fill-opacity="0.2" stroke="none"`);
    for (let i = 0; i < 9; i++) s.circle(...polar(0.5, 0.5, 0.35, (i / 9) * 2 * Math.PI), 0.08);
    s.path(s.poly(turnedRect(0.5, 0.5, 0.42, 0.09, 0.6)));
    s.path(s.poly(turnedRect(0.5, 0.5, 0.42, 0.09, -0.6)));
    if (s.lit) flame(s, 0.5, 0.5, 0.15);
  }),
  cage: draw((s) => {
    s.circle(0.5, 0.5, 0.4, `fill="${s.ink}" fill-opacity="0.08" stroke-width="${f(s.sw * 1.3)}"`);
    for (const u of [0.26, 0.42, 0.58, 0.74]) {
      const h = Math.sqrt(0.4 * 0.4 - (u - 0.5) ** 2);
      s.line(s.poly([[u, 0.5 - h], [u, 0.5 + h]], false));
    }
    s.line(s.poly([[0.1, 0.5], [0.9, 0.5]], false), true);
    s.circle(0.5, 0.5, 0.07);
  }),
  totem: draw((s) => {
    // poteau vu de dessus (spec 5b §5 bis) : socle rond, quatre ailes déployées en éventail autour d'une tête
    // ronde ; la figure est la même à toutes les rotations
    s.circle(0.5, 0.5, 0.45, `fill="${s.ink}" fill-opacity="0.08" ${s.thin()}`);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      // aile : éventail de trois plumes au bord festonné
      const tips = [-0.34, 0, 0.34].map((da) => polar(0.5, 0.5, 0.41, a + da));
      const notches = [-0.18, 0.18].map((da) => polar(0.5, 0.5, 0.33, a + da));
      let d = `M${s.pt(...polar(0.5, 0.5, 0.16, a - 0.32))}L${s.pt(...tips[0]!)}`;
      d += `Q${s.pt(...polar(0.5, 0.5, 0.4, a - 0.22))} ${s.pt(...notches[0]!)}`;
      d += `Q${s.pt(...polar(0.5, 0.5, 0.44, a - 0.1))} ${s.pt(...tips[1]!)}`;
      d += `Q${s.pt(...polar(0.5, 0.5, 0.44, a + 0.1))} ${s.pt(...notches[1]!)}`;
      d += `Q${s.pt(...polar(0.5, 0.5, 0.4, a + 0.22))} ${s.pt(...tips[2]!)}`;
      d += `L${s.pt(...polar(0.5, 0.5, 0.16, a + 0.32))}Z`;
      s.path(d, `fill="${s.ink}" fill-opacity="0.5" ${s.thin()}`);
    }
    s.circle(0.5, 0.5, 0.17, `stroke-width="${f(s.sw * 1.4)}"`);
    // visage gravé sur la tête : deux yeux et une bouche
    s.dot(0.44, 0.46, 0.04).dot(0.56, 0.46, 0.04);
    s.line(s.poly([[0.44, 0.57], [0.56, 0.57]], false), true);
  }),
  cauldron: draw((s) => {
    for (const a of [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]) s.dot(...polar(0.5, 0.5, 0.38, a), 0.06);
    s.line(s.poly(arcPts(0.5, 0.5, 0.42, Math.PI - 0.35, Math.PI + 0.35, 4), false));
    s.line(s.poly(arcPts(0.5, 0.5, 0.42, -0.35, 0.35, 4), false));
    s.circle(0.5, 0.5, 0.34, `stroke-width="${f(s.sw * 1.4)}"`);
    s.circle(0.5, 0.5, 0.25, `fill="${s.ink}" fill-opacity="0.35" ${s.thin()}`);
    s.circle(0.42, 0.44, 0.06, s.thin()).circle(0.58, 0.56, 0.05, s.thin()).circle(0.56, 0.38, 0.04, s.thin());
  }),
  'summoning-circle': draw((s) => {
    s.circle(1.5, 1.5, 1.36, `fill="none"`);
    s.circle(1.5, 1.5, 1.16, `fill="none"`);
    const star = Array.from({ length: 5 }, (_, i) => polar(1.5, 1.5, 1.16, -Math.PI / 2 + (i * 4 * Math.PI) / 5));
    s.line(s.poly(star));
    // runes entre les deux cercles, bougies aux pointes
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * 2 * Math.PI + 0.2;
      s.line(s.poly([polar(1.5, 1.5, 1.2, a), polar(1.5, 1.5, 1.32, a + 0.06)], false), true);
    }
    for (let i = 0; i < 5; i++) {
      const [u, v] = polar(1.5, 1.5, 1.16, -Math.PI / 2 + (i * 2 * Math.PI) / 5);
      s.circle(u, v, 0.09);
      s.dot(u, v, 0.045);
    }
  }),
  'summoning-circle-small': draw(s => {
    s.circle(0.5, 0.5, 0.42, 'fill="none"');
    const star = Array.from({ length: 5 }, (_, i) => polar(0.5, 0.5, 0.34, -Math.PI / 2 + i * 4 * Math.PI / 5));
    s.line(s.poly(star), true);
  }),
  telescope: draw((s) => {
    // trépied fin sous une lunette épaisse, en diagonale
    for (const a of [-Math.PI / 2 - 0.5, Math.PI / 6 + 0.3, (5 * Math.PI) / 6 - 0.2]) {
      s.line(s.poly([[0.5, 0.5], polar(0.5, 0.5, 0.34, a)], false), true);
      s.dot(...polar(0.5, 0.5, 0.34, a), 0.045);
    }
    const a = -Math.PI / 4, c = Math.cos(a), sn = Math.sin(a);
    const at = (t: number, w: number): Pt => [0.5 + c * t - sn * w, 0.5 + sn * t + c * w];
    s.path(s.poly([at(-0.4, 0.07), at(0.28, 0.12), at(0.28, -0.12), at(-0.4, -0.07)]));
    s.path(s.poly([at(0.28, 0.15), at(0.42, 0.15), at(0.42, -0.15), at(0.28, -0.15)]), `fill="${s.ink}" fill-opacity="0.45"`);
    s.path(s.poly([at(-0.44, 0.06), at(-0.36, 0.06), at(-0.36, -0.06), at(-0.44, -0.06)]), `fill="${s.ink}" fill-opacity="0.45"`);
    s.line(s.poly([at(0, 0.1), at(0, -0.1)], false), true);
    s.dot(0.5, 0.5, 0.05);
  }),
  minecart: draw((s) => {
    for (const [u, v] of [[0.08, 0.22], [0.8, 0.22], [0.08, 0.64], [0.8, 0.64]] as const) s.path(s.rectD(u, v, 0.12, 0.16), `fill="${s.ink}" fill-opacity="0.6"`);
    s.path(s.rectD(0.18, 0.12, 0.64, 0.76), `stroke-width="${f(s.sw * 1.3)}"`);
    s.line(s.rectD(0.27, 0.21, 0.46, 0.58), true);
    s.path(s.poly([[0.32, 0.34], [0.46, 0.28], [0.52, 0.42], [0.38, 0.48]]), `fill="${s.ink}" fill-opacity="0.35" ${s.thin()}`);
    s.path(s.poly([[0.52, 0.5], [0.66, 0.46], [0.68, 0.62], [0.54, 0.66]]), `fill="${s.ink}" fill-opacity="0.35" ${s.thin()}`);
    s.path(s.poly([[0.32, 0.56], [0.44, 0.56], [0.44, 0.7], [0.32, 0.7]]), `fill="${s.ink}" fill-opacity="0.35" ${s.thin()}`);
  }),
  ore: draw((s) => {
    // petit tas de pépites anguleuses pleines (spec 5b §5 bis), un éclat en haut à droite : les rochers et les
    // gravats sont des pierres claires cernées, le minerai est fait de blocs d'encre
    s.tone(s.blobD([[0.12, 0.62], [0.24, 0.32], [0.5, 0.22], [0.78, 0.36], [0.9, 0.66], [0.66, 0.86], [0.3, 0.86]]), 0.14);
    const nuggets: Pt[][] = [
      [[0.36, 0.3], [0.52, 0.26], [0.56, 0.42], [0.4, 0.48]],
      [[0.2, 0.5], [0.34, 0.44], [0.4, 0.62], [0.22, 0.66]],
      [[0.44, 0.5], [0.62, 0.46], [0.66, 0.64], [0.5, 0.7], [0.42, 0.62]],
      [[0.66, 0.4], [0.8, 0.5], [0.72, 0.62]],
      [[0.7, 0.66], [0.84, 0.68], [0.78, 0.8], [0.64, 0.78]],
      [[0.28, 0.7], [0.44, 0.74], [0.36, 0.84]],
    ];
    for (const n of nuggets) s.path(s.poly(n), `fill="${s.ink}"`);
    // éclat : étoile à quatre branches, trait fin, sur le papier
    s.path(s.poly(starPts(0.8, 0.2, 0.15, 0.045, 4)), `${s.thin()}`);
  }),
  'tool-rack': draw((s) => {
    // barre murale, outils accrochés manche contre le mur (spec 5b §5 bis)
    s.path(s.rectD(0.06, 0.14, 1.88, 0.16));
    // pioche : manche, fer en croissant aux deux pointes, plus épais au milieu
    s.path(s.rectD(0.46, 0.3, 0.08, 0.64));
    s.path(`M${s.pt(0.1, 0.64)}Q${s.pt(0.5, 0.26)} ${s.pt(0.9, 0.64)}Q${s.pt(0.5, 0.52)} ${s.pt(0.1, 0.64)}Z`,
      `fill="${s.ink}" fill-opacity="0.6"`);
    // pelle : poignée en T, manche, lame en feuille pointue avec sa nervure
    s.path(s.rectD(1.06, 0.3, 0.2, 0.08));
    s.path(s.rectD(1.12, 0.38, 0.08, 0.2));
    s.path(`M${s.pt(1.16, 0.56)}Q${s.pt(1.38, 0.62)} ${s.pt(1.34, 0.76)}Q${s.pt(1.28, 0.88)} ${s.pt(1.16, 0.97)}`
      + `Q${s.pt(1.04, 0.88)} ${s.pt(0.98, 0.76)}Q${s.pt(0.94, 0.62)} ${s.pt(1.16, 0.56)}Z`, `fill="${s.ink}" fill-opacity="0.3"`);
    s.line(s.poly([[1.16, 0.6], [1.16, 0.86]], false), true);
    // marteau
    s.path(s.rectD(1.67, 0.3, 0.07, 0.6));
    s.path(s.rectD(1.56, 0.66, 0.3, 0.16), `fill="${s.ink}" fill-opacity="0.6"`);
  }),
  tree: draw((s) => {
    // couronne festonnée aux lobes inégaux (fixes), petit feston intérieur ; à l'échelle de l'empreinte (grand
    // arbre de 2×2 cases de l'extérieur, spec style symétrique §6 ter)
    const k = s.W;
    const lobes = TREE_LOBES.length;
    const at = (i: number) => polar(0.5 * k, 0.5 * k, (0.36 + TREE_LOBES[i % lobes]! * 0.4) * k, (i / lobes) * 2 * Math.PI);
    let d = `M${s.pt(...at(0))}`;
    for (let i = 0; i < lobes; i++) {
      d += `Q${s.pt(...polar(0.5 * k, 0.5 * k, (0.47 + TREE_LOBES[i]!) * k, ((i + 0.5) / lobes) * 2 * Math.PI))} ${s.pt(...at(i + 1))}`;
    }
    s.path(d + 'Z', `fill="${s.ink}" fill-opacity="0.15"`);
    // houppier intérieur, décentré : un petit feston fermé
    const inner = (i: number) => polar(0.46 * k, 0.46 * k, 0.17 * k, (i / 6) * 2 * Math.PI + 0.3);
    let e = `M${s.pt(...inner(0))}`;
    for (let i = 0; i < 6; i++) e += `Q${s.pt(...polar(0.46 * k, 0.46 * k, 0.25 * k, ((i + 0.5) / 6) * 2 * Math.PI + 0.3))} ${s.pt(...inner(i + 1))}`;
    s.line(e + 'Z', true);
  }),
  fountain: draw((s) => {
    s.circle(1, 1, 0.88, `stroke-width="${f(s.sw * 1.3)}"`);
    s.circle(1, 1, 0.74, `fill="${s.ink}" fill-opacity="0.14" ${s.thin()}`);
    for (const a of [0.5, 2.6, 4.6]) s.line(s.poly(arcPts(1, 1, 0.56, a, a + 0.9, 5), false), true);
    s.circle(1, 1, 0.3);
    s.circle(1, 1, 0.18, `fill="${s.ink}" fill-opacity="0.25" ${s.thin()}`);
    s.dot(1, 1, 0.06);
  }),
  'round-table': draw((s) => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 2 * Math.PI + Math.PI / 8;
      s.path(s.poly(turnedRect(...polar(1.5, 1.5, 1.2, a), 0.24, 0.36, a)));
    }
    s.circle(1.5, 1.5, 0.94);
    s.circle(1.5, 1.5, 0.8, s.thin());
  }),
  'round-table-small': draw(s => {
    for (const a of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
      s.path(s.poly(turnedRect(...polar(0.5, 0.5, 0.37, a), 0.12, 0.11, a)));
    }
    s.circle(0.5, 0.5, 0.26);
    s.circle(0.5, 0.5, 0.19, s.thin());
  }),
  // ajouts d'état (spec lieux et états §8) : butin, camp des monstres
  loot: draw((s) => {
    // tas cerné de tirets ; sac noué, épée en travers, pièces
    s.ellipse(0.5, 0.56, 0.42, 0.36, `fill="${s.ink}" fill-opacity="0.12" stroke-dasharray="0.12 0.07" ${s.thin()}`);
    for (const [u, v] of [[0.66, 0.74], [0.8, 0.56], [0.5, 0.84], [0.78, 0.8]] as const) s.circle(u, v, 0.075, s.thin());
    s.path(s.poly([[0.2, 0.42], [0.42, 0.36], [0.5, 0.56], [0.44, 0.76], [0.22, 0.8], [0.12, 0.62]]));
    s.line(s.poly([[0.22, 0.42], [0.3, 0.3], [0.38, 0.38]], false), true);
    s.line(s.poly([[0.14, 0.18], [0.86, 0.48]], false), false, `stroke-width="${f(s.sw * 1.5)}"`);
    s.line(s.poly([[0.26, 0.12], [0.18, 0.32]], false), false, `stroke-width="${f(s.sw * 1.3)}"`);
    s.dot(0.12, 0.17, 0.045);
  }),
  campfire: draw((s) => {
    // foyer de pierres, bûches croisées, grande flamme (allumé : les monstres entretiennent leurs feux)
    s.circle(0.5, 0.5, 0.33, `fill="${s.ink}" fill-opacity="0.2" stroke="none"`);
    for (let i = 0; i < 9; i++) s.circle(...polar(0.5, 0.5, 0.37, (i / 9) * 2 * Math.PI + 0.2), 0.075);
    for (const a of [0.3, 2.4, 4.4]) s.path(s.poly(turnedRect(...polar(0.5, 0.5, 0.12, a), 0.4, 0.1, a)));
    if (s.lit) {
      s.path(s.poly(starPts(0.5, 0.5, 0.2, 0.09, 6)), `fill="${s.ink}" fill-opacity="0.8" ${s.thin()}`);
      s.circle(0.5, 0.5, 0.06, `fill="${s.paper}" stroke="none"`);
    }
  }),
  'fur-bedroll': draw((s) => {
    // peau aux bords effilochés (festons fixes), mèches, ballot en guise d'oreiller contre le mur
    const pts = FUR_R.map((k, i): Pt => {
      const a = (i / FUR_R.length) * 2 * Math.PI;
      return [0.5 + Math.cos(a) * 0.4 * k, 1 + Math.sin(a) * 0.86 * k];
    });
    s.path(s.poly(pts), `fill="${s.paper}"`);
    s.tone(s.poly(pts), 0.12);
    for (let i = 0; i < 5; i++) {
      const v = 0.78 + i * 0.22;
      s.line(s.poly([[0.32, v], [0.4, v + 0.07]], false), true);
      s.line(s.poly([[0.58, v + 0.1], [0.66, v + 0.17]], false), true);
    }
    s.ellipse(0.5, 0.4, 0.24, 0.14, `fill="${s.ink}" fill-opacity="0.3" ${s.thin()}`);
  }),
  flotsam: draw((s) => {
    // débris flottants (Inondé) : rides autour, planche brisée en biais, caisse éventrée et éclat
    s.line(s.blobD([[0.08, 0.5], [0.2, 0.14], [0.56, 0.08], [0.9, 0.24], [0.92, 0.62], [0.7, 0.9], [0.3, 0.92], [0.1, 0.78]]), true,
      'stroke-opacity="0.5" stroke-dasharray="0.16 0.08"');
    const plank = s.poly([[0.16, 0.36], [0.78, 0.2], [0.74, 0.3], [0.82, 0.34], [0.2, 0.5]]);
    s.path(plank).tone(plank, 0.2);
    s.line(s.poly([[0.3, 0.38], [0.6, 0.3]], false), true);
    s.path(s.poly(turnedRect(0.56, 0.66, 0.3, 0.26, 0.35)));
    s.line(s.poly(turnedRect(0.56, 0.66, 0.18, 0.14, 0.35)), true);
    s.path(s.poly(turnedRect(0.28, 0.7, 0.2, 0.07, -0.6)), s.thin());
  }),
  // variantes cassées du mobilier (spec lieux et états §8), à l'empreinte de l'objet intact
  // grandes bibliothèques (spec bibliothèques) : lutrin, échelle de bibliothèque, pile de livres, globe
  lectern: draw((s) => {
    // pied et patins, pupitre incliné (plus large devant), livre ouvert
    s.line(s.poly([[0.5, 0.7], [0.5, 0.88]], false));
    s.line(s.poly([[0.3, 0.9], [0.7, 0.9]], false));
    s.path(s.poly([[0.2, 0.16], [0.8, 0.16], [0.88, 0.72], [0.12, 0.72]]));
    s.path(s.rectD(0.27, 0.28, 0.46, 0.34), s.thin());
    s.line(s.poly([[0.5, 0.28], [0.5, 0.62]], false), true);
    for (const v of [0.38, 0.46, 0.54]) {
      s.line(s.poly([[0.32, v], [0.45, v]], false), true);
      s.line(s.poly([[0.55, v], [0.68, v]], false), true);
    }
  }),
  'library-ladder': draw((s) => {
    // montants appuyés au rayonnage (v = 0), plus écartés au pied ; barreaux ; patins
    const rail = (t: number): [Pt, Pt] => [[0.34 - 0.1 * t, 0.06 + 0.84 * t], [0.66 + 0.1 * t, 0.06 + 0.84 * t]];
    s.path(s.poly([rail(0)[0], rail(1)[0]], false), `fill="none" stroke-width="${f(s.sw * 1.3)}"`);
    s.path(s.poly([rail(0)[1], rail(1)[1]], false), `fill="none" stroke-width="${f(s.sw * 1.3)}"`);
    for (const t of [0.14, 0.32, 0.5, 0.68, 0.86]) s.line(s.poly(rail(t), false), true);
    s.dot(0.24, 0.9, 0.045);
    s.dot(0.76, 0.9, 0.045);
  }),
  'book-pile': draw((s) => {
    // trois livres empilés, un peu de travers, du plus grand au plus petit ; dos foncé, tranche des pages
    const books: [number, number, number, number, number][] = [
      [0.5, 0.52, 0.7, 0.5, 0.12], [0.5, 0.5, 0.58, 0.42, -0.2], [0.51, 0.49, 0.46, 0.32, 0.38],
    ];
    for (const [cu, cv, w, h, a] of books) {
      const r = turnedRect(cu, cv, w, h, a);
      s.path(s.poly(r));
      // dos du livre : bande foncée le long d'un grand côté
      const spine = turnedRect(cu + Math.sin(a) * (h / 2 - 0.05), cv - Math.cos(a) * (h / 2 - 0.05), w, 0.1, a);
      s.path(s.poly(spine), `fill="${s.ink}" fill-opacity="0.45" ${s.thin()}`);
    }
  }),
  globe: draw((s) => {
    // cercle d'horizon (anneau de bois), sphère, terres en aplat, un méridien
    s.circle(0.5, 0.5, 0.42, `fill="none" ${s.thin()}`);
    s.circle(0.5, 0.5, 0.31);
    s.tone(s.blobD([[0.32, 0.36], [0.46, 0.27], [0.56, 0.38], [0.48, 0.5], [0.34, 0.5]]), 0.4);
    s.tone(s.blobD([[0.56, 0.56], [0.7, 0.5], [0.74, 0.64], [0.62, 0.74], [0.54, 0.68]]), 0.4);
    s.ellipse(0.5, 0.5, 0.13, 0.31, `fill="none" ${s.thin()}`);
    for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) s.dot(...polar(0.5, 0.5, 0.42, a), 0.035);
  }),
  'bed-broken': draw((s) => {
    // cadre effondré d'un côté, couverture glissée, planche détachée
    s.path(s.poly([[0.12, 0.1], [0.88, 0.1], [0.88, 1.2], [0.7, 1.36], [0.74, 1.9], [0.12, 1.9]]));
    s.path(s.rectD(0.12, 0.1, 0.76, 0.1), `fill="${s.ink}" fill-opacity="0.35"`);
    s.tone(s.poly([[0.16, 0.86], [0.66, 0.74], [0.72, 1.4], [0.7, 1.86], [0.16, 1.86]]), 0.15);
    s.line(s.poly([[0.16, 0.86], [0.66, 0.74]], false));
    s.path(s.poly(turnedRect(0.86, 1.62, 0.08, 0.5, 0.35)));
  }),
  'bookshelf-broken': draw((s) => {
    // étagère brisée en deux, livres tombés devant
    s.path(s.poly([[0.08, 0.14], [0.98, 0.14], [0.9, 0.36], [1.02, 0.6], [0.08, 0.6]]));
    s.path(s.poly([[1.14, 0.14], [1.92, 0.14], [1.92, 0.6], [1.2, 0.6], [1.1, 0.38]]));
    for (const [u0, u1] of [[0.16, 0.3], [0.42, 0.52], [1.3, 1.44], [1.6, 1.7]] as const) s.path(s.rectD(u0, 0.2, u1 - u0, 0.3), s.thin());
    s.path(s.poly(turnedRect(0.56, 0.8, 0.22, 0.14, 0.5)), `fill="${s.ink}" fill-opacity="0.4" ${s.thin()}`);
    s.path(s.poly(turnedRect(1.06, 0.84, 0.2, 0.13, -0.4)), s.thin());
    s.path(s.poly(turnedRect(1.5, 0.78, 0.22, 0.14, 1.2)), `fill="${s.ink}" fill-opacity="0.4" ${s.thin()}`);
  }),
  'desk-broken': draw((s) => {
    // plateau fendu, livre et encrier renversés
    s.path(s.poly([[0.1, 0.14], [1.02, 0.14], [0.94, 0.4], [1.04, 0.7], [0.1, 0.7]]));
    s.path(s.poly([[1.14, 0.2], [1.9, 0.12], [1.92, 0.66], [1.18, 0.74], [1.08, 0.44]]));
    s.path(s.poly(turnedRect(0.5, 0.42, 0.5, 0.3, 0.2)));
    s.circle(1.5, 0.84, 0.07, `fill="${s.ink}" fill-opacity="0.6"`);
    s.tone(s.blobD([[1.56, 0.78], [1.8, 0.76], [1.84, 0.94], [1.6, 0.96]]), 0.3);
  }),
  'minecart-broken': draw((s) => {
    // caisse de travers, une roue détachée, minerai répandu
    s.path(s.poly(turnedRect(0.46, 0.44, 0.6, 0.66, 0.3)), `stroke-width="${f(s.sw * 1.3)}"`);
    s.line(s.poly(turnedRect(0.46, 0.44, 0.42, 0.48, 0.3)), true);
    s.circle(0.84, 0.82, 0.08, `fill="${s.ink}" fill-opacity="0.6"`);
    for (const n of [[[0.62, 0.78], [0.72, 0.74], [0.74, 0.86], [0.64, 0.9]], [[0.28, 0.82], [0.38, 0.8], [0.36, 0.92]]] as Pt[][]) {
      s.path(s.poly(n), `fill="${s.ink}"`);
    }
  }),
  'pew-broken': draw((s) => {
    // banc rompu au milieu, les deux moitiés de biais, échardes
    s.path(s.poly([[0.12, 0.2], [1.36, 0.2], [1.3, 0.34], [1.42, 0.5], [1.3, 0.72], [0.12, 0.72]]));
    s.path(s.rectD(0.06, 0.16, 0.1, 0.62));
    s.path(s.poly([[1.66, 0.3], [2.88, 0.18], [2.92, 0.7], [1.7, 0.82], [1.6, 0.6], [1.72, 0.48]]));
    s.path(s.rectD(2.84, 0.16, 0.1, 0.62));
    s.line(s.poly([[1.46, 0.56], [1.56, 0.62]], false) + s.poly([[1.44, 0.3], [1.54, 0.24]], false), true);
  }),
  'shelf-broken': draw((s) => {
    // planche tombée d'un côté, pots brisés devant
    s.path(s.poly([[0.08, 0.16], [1.92, 0.16], [1.92, 0.6], [1.2, 0.6], [1.08, 0.42], [0.96, 0.6], [0.08, 0.6]]));
    for (const u of [0.3, 0.52, 1.6]) s.circle(u, 0.38, 0.08, s.thin());
    s.line(s.poly(arcPts(1.1, 0.8, 0.1, 3.4, 6.1, 5), false), true);
    s.line(s.poly(arcPts(1.36, 0.84, 0.08, 0.2, 2.8, 5), false), true);
  }),
  'tool-rack-broken': draw((s) => {
    // barre décrochée, outils tombés en vrac
    s.path(s.poly([[0.06, 0.14], [0.94, 0.14], [0.96, 0.3], [0.06, 0.3]]));
    s.path(s.poly(turnedRect(1.42, 0.3, 0.9, 0.16, 0.22)));
    s.path(s.poly(turnedRect(0.5, 0.62, 0.08, 0.6, 1.1)));
    s.path(`M${s.pt(0.16, 0.84)}Q${s.pt(0.5, 0.56)} ${s.pt(0.86, 0.78)}Q${s.pt(0.5, 0.7)} ${s.pt(0.16, 0.84)}Z`, `fill="${s.ink}" fill-opacity="0.6"`);
    s.path(s.poly(turnedRect(1.5, 0.74, 0.07, 0.5, -1.2)));
    s.path(s.poly(turnedRect(1.3, 0.62, 0.3, 0.16, -1.2)), `fill="${s.ink}" fill-opacity="0.6"`);
  }),
  'weapon-rack-broken': draw((s) => {
    // râtelier fendu, épée et lance tombées devant
    s.path(s.poly([[0.1, 0.16], [0.96, 0.16], [0.9, 0.34], [0.1, 0.34]]));
    s.path(s.poly([[1.1, 0.16], [1.9, 0.16], [1.9, 0.34], [1.04, 0.34]]));
    s.line(s.poly([[0.24, 0.84], [0.8, 0.58]], false));
    s.line(s.poly([[0.4, 0.62], [0.52, 0.86]], false));
    s.line(s.poly([[1, 0.8], [1.6, 0.6]], false));
    s.path(s.poly([[1.6, 0.6], [1.76, 0.5], [1.82, 0.62], [1.68, 0.68]]));
  }),
};

// ---------------------------------------------------------------------------------------------------------------
// Ajouts d'état hors objets (spec lieux et états §8) : fissures, rails, éboulis, marques

/** Rotation d'un dessin appuyé sur la paroi de ce côté (même convention que les objets : `v = 0` contre elle). */
const SIDE_ROT: Readonly<Record<Side, 0 | 90 | 180 | 270>> = { n: 0, e: 90, s: 180, w: 270 };

/** Crayon d'un rectangle de cases `w × h` (sur le plan) dont la paroi d'appui est du côté `back`. */
function penOver(x: number, y: number, w: number, h: number, back: Side, ink: string, paper: string, stroke: number, rng: Rng | null): Pen {
  return new Pen({ prop: '', x, y, w, h, rot: SIDE_ROT[back], roomId: -1 }, ink, paper, stroke, rng);
}

/** Fissures : un seul tracé, trait fin ; chaque fissure tient dans sa case (le tracé est déjà irrégulier). */
export function crackSvg(cracks: readonly Crack[], ink: string, stroke: number): string {
  return `<path d="${cracks.map((c) => c.d).join('')}" fill="none" stroke="${ink}" stroke-width="${f(stroke * 0.8)}" `
    + 'stroke-linecap="round" stroke-linejoin="round"/>';
}

/** Rails d'un wagonnet : deux rails sous ses roues, traverses toutes les 0,33 case. */
export function railSvg(r: Rail, ink: string, paper: string, stroke: number, rng: Rng | null): string {
  const a = r.cells[0]!, n = r.cells.length;
  // repère local : `u` en travers de la voie, `v` le long
  const s = r.horizontal ? penOver(a.x, a.y, n, 1, 'e', ink, paper, stroke, rng) : penOver(a.x, a.y, 1, n, 'n', ink, paper, stroke, rng);
  let ties = '';
  for (let v = 0.17; v < n; v += 0.33) ties += s.poly([[0.04, v], [0.96, v]], false);
  s.line(ties, false, `stroke-opacity="0.55"`);
  s.line(s.poly([[0.16, 0.04], [0.16, n - 0.04]], false) + s.poly([[0.84, 0.04], [0.84, n - 0.04]], false), false, `stroke-width="${f(stroke * 1.1)}"`);
  return s.toString();
}

/** Pierre irrégulière de rayon `R` autour de `(cu, cv)` (repère local du crayon). */
function stonePts(cu: number, cv: number, R: number, rng: Rng): Pt[] {
  const k = rng.int(5, 7);
  return Array.from({ length: k }, (_, j) => polar(cu, cv, R * (0.8 + rng.next() * 0.3), (j / k) * 2 * Math.PI + rng.next() * 0.4));
}

/**
 * Éboulis : poussière et pierres serrées contre la paroi `back`, sur 0,68 case de large ; le passage le long de
 * l'autre paroi reste clair. Pierres tirées sur `stones` (même dessin dans tous les styles), décalage à main levée
 * sur `rng`.
 */
export function rockfallSvg(rf: Rockfall, ink: string, paper: string, stroke: number, stones: Rng, rng: Rng | null): string {
  const xs = rf.cells.map((c) => c.x), ys = rf.cells.map((c) => c.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  const s = penOver(x, y, Math.max(...xs) - x + 1, Math.max(...ys) - y + 1, rf.back, ink, paper, stroke, rng);
  const L = s.W;
  s.tone(s.blobD([[-0.1, 0], [L + 0.1, 0], [L + 0.05, 0.55], [L * 0.7, 0.76], [L * 0.3, 0.74], [-0.05, 0.55]]), 0.16);
  // grosses pierres contre la paroi (le mur épais en couvre le bord), moyennes devant, cailloux au bord du passage
  const big = Math.round(L * 2.2), mid = Math.round(L * 2.4);
  for (let i = 0; i < big; i++) {
    const R = 0.17 + stones.next() * 0.06;
    const cu = 0.2 + ((i + stones.next() * 0.6) / big) * (L - 0.4), cv = 0.3 + stones.next() * 0.06;
    const d = s.poly(stonePts(cu, cv, R, stones));
    s.path(d);
    s.tone(d, i % 2 === 0 ? 0.25 : 0.12);
    s.line(s.poly([[cu - R * 0.3, cv - R * 0.5], [cu, cv], [cu + R * 0.2, cv + R * 0.4]], false), true);
  }
  for (let i = 0; i < mid; i++) {
    const R = 0.07 + stones.next() * 0.04;
    const cu = 0.12 + ((i + stones.next()) / mid) * (L - 0.24), cv = 0.5 + stones.next() * 0.06;
    s.path(s.poly(stonePts(cu, cv, R, stones)));
  }
  for (let i = 0; i < Math.round(L * 3); i++) s.dot(0.1 + stones.next() * (L - 0.2), 0.62 + stones.next() * 0.06, 0.035);
  return s.toString();
}

/**
 * Torche murale (spec lieux et états §8), lisible sur le plan entier : halo de lumière, fixation épaisse contre
 * la paroi `dir`, flamme pleine.
 */
function torchSvg(m: Mark, ink: string, paper: string, stroke: number, rng: Rng | null): string {
  const s = penOver(m.at.x, m.at.y, 1, 1, m.dir, ink, paper, stroke, rng);
  // la base est sous le mur (épais en encre) : la flamme est tenue à près d'une demi-case de la paroi
  s.circle(0.5, 0.46, 0.46, `fill="${ink}" fill-opacity="0.12" stroke="none"`);
  s.path(s.rectD(0.36, -0.04, 0.28, 0.14), `fill="${ink}"`);
  s.line(s.poly([[0.5, 0.06], [0.5, 0.34]], false), false, `stroke-width="${f(stroke * 2.4)}"`);
  s.path(s.poly(starPts(0.5, 0.48, 0.29, 0.12, 5)), `fill="${ink}" fill-opacity="0.9" ${s.thin()}`);
  s.circle(0.5, 0.5, 0.06, `fill="${paper}" stroke="none"`);
  return s.toString();
}

/**
 * Barricade de planches (spec lieux et états §8) devant la porte du côté `dir`, dans la case de la salle : deux
 * planches en travers, une en biais, plus larges que l'ouverture, clouées ; lisible sur le plan entier.
 */
function barricadeMarkSvg(m: Mark, ink: string, paper: string, stroke: number, rng: Rng | null): string {
  const s = penOver(m.at.x, m.at.y, 1, 1, m.dir, ink, paper, stroke, rng);
  const planks: Pt[][] = [
    turnedRect(0.5, 0.2, 1.5, 0.2, 0.05),
    turnedRect(0.5, 0.48, 1.44, 0.2, -0.06),
    turnedRect(0.5, 0.34, 1.5, 0.18, 0.42),
  ];
  for (const pl of planks) {
    const d = s.poly(pl);
    s.path(d, `stroke-width="${f(stroke * 1.3)}"`).tone(d, 0.3);
  }
  for (const [u, v] of [[-0.12, 0.18], [1.12, 0.21], [-0.1, 0.51], [1.1, 0.45], [0.02, 0.06], [0.98, 0.63]] as const) s.dot(u, v, 0.04);
  return s.toString();
}

/** Dessin des marques, par genre. */
export const MARKS: Record<Mark['kind'], (m: Mark, ink: string, paper: string, stroke: number, rng: Rng | null) => string> = {
  torch: torchSvg,
  barricade: barricadeMarkSvg,
};

// ---------------------------------------------------------------------------------------------------------------
// Escaliers entre niveaux (spec multi-niveaux §7)

/**
 * Symbole d'une extrémité d'escalier, en cases : rectangle dessiné `(x, y, w, h)` (dans sa zone 3×3), sens de la
 * marche `dir` (de l'entrée de la volée vers son autre bout : on y va pour changer de niveau), extrémité (`both` :
 * niveau du milieu d'une tour, traversé par le colimaçon) et palier d'un escalier d'honneur, au bout de la volée
 * côté entrée (`near`) ou à l'autre bout (`far`).
 */
export interface StairDraw {
  x: number;
  y: number;
  w: number;
  h: number;
  dir: Side;
  end: 'top' | 'bottom' | 'both';
  landing?: 'near' | 'far';
}

/** Volée : écart des marches, retrait des limons, longueur du palier, flèche (bouts, pointe, halo). */
const STEP_GAP = 0.34;
const STRINGER = 0.08;
const LANDING = 0.75;
const STAIR_ARROW_W = 0.26;
const STAIR_ARROW_L = 0.38;
const STAIR_HALO = 0.18;
/** Rampe : écart des hachures de pente, longueurs longue et courte (part de la longueur de la rampe). */
const HACHURE_GAP = 0.24;
const HACHURE_LONG = 0.55;
const HACHURE_SHORT = 0.28;

/** Flèche le long de l'axe de la volée, de `v0` à `v1` (pointe en `v1`), au milieu de la largeur. */
function runArrow(s: Pen, v0: number, v1: number): void {
  const u = s.W / 2, k = v1 > v0 ? 1 : -1;
  const base = v1 - k * STAIR_ARROW_L;
  const shaft = s.poly([[u, v0], [u, base]], false);
  const head = s.poly([[u, v1], [u + STAIR_ARROW_W, base], [u - STAIR_ARROW_W, base]]);
  s.path(shaft + head, `fill="${s.paper}" stroke="${s.paper}" stroke-width="${f(STAIR_HALO)}"`);
  s.line(shaft, false, `stroke-width="${f(s.sw * 1.6)}"`);
  s.path(head, `fill="${s.ink}"`);
}

/**
 * Volée droite (`ramp` : rampe) dans le repère du crayon : `u` en travers, `v` dans le sens de la marche. En haut
 * (`top`), la volée s'enfonce : aplats de plus en plus sombres vers son bout ; en bas (`bottom`), elle est coupée par
 * le plan, trait de coupe en zigzag, marches au-delà omises (sauf vers un palier d'honneur). Rampe : hachures de
 * pente depuis son bord haut (côté entrée en haut, au bout en bas).
 */
function flight(s: Pen, end: StairDraw['end'], landing: StairDraw['landing'], ramp: boolean): void {
  const W = s.W, H = s.H, m = STRINGER;
  s.path(s.rectD(0, 0, W, H), 'stroke="none"');
  const [l0, l1] = landing === 'near' ? [0, LANDING] : landing === 'far' ? [H - LANDING, H] : [0, 0];
  const [r0, r1] = landing === 'near' ? [LANDING, H] : landing === 'far' ? [0, H - LANDING] : [0, H];
  const cut = end === 'bottom' && landing === undefined ? r0 + (r1 - r0) * 0.62 : null;
  if (end === 'top') {
    // la volée descend vers son bout : trois aplats de plus en plus sombres
    const len = (r1 - r0) * 0.6;
    for (let i = 0; i < 3; i++) s.tone(s.rectD(m, r1 - len + (i * len) / 3, W - 2 * m, len / 3), 0.07 * (i + 1));
  }
  const stop = cut ?? r1;
  let d = '';
  if (ramp) {
    const high = end === 'bottom' ? r1 : r0, k = end === 'bottom' ? -1 : 1;
    let i = 0;
    for (let u = m + HACHURE_GAP / 2; u < W - m; u += HACHURE_GAP, i++) {
      const len = (r1 - r0) * (i % 2 ? HACHURE_SHORT : HACHURE_LONG);
      const a = high, b = high + k * len;
      if (cut !== null && Math.max(a, b) > cut) continue;
      d += s.poly([[u, a], [u, b]], false);
    }
  } else {
    const n = Math.max(3, Math.round((r1 - r0) / STEP_GAP));
    for (let i = 1; i < n; i++) {
      const v = r0 + ((r1 - r0) * i) / n;
      if (v < stop - 0.05) d += s.poly([[m, v], [W - m, v]], false);
    }
  }
  if (d) s.line(d, !ramp);
  // limons (bords de la volée) et palier
  s.line(s.poly([[m, r0], [m, stop]], false) + s.poly([[W - m, r0], [W - m, stop]], false));
  if (landing) s.line(s.poly([[m, landing === 'near' ? l1 : l0], [W - m, landing === 'near' ? l1 : l0]], false), false, `stroke-width="${f(s.sw * 1.6)}"`);
  if (cut !== null) {
    const j = 0.16;
    s.line(s.poly([[0, cut + 0.18], [W * 0.42, cut + 0.18], [W * 0.47, cut - j], [W * 0.53, cut + j], [W * 0.58, cut - 0.18], [W, cut - 0.18]], false));
  }
  const v0 = 0.28, v1 = (cut ?? H) - 0.3;
  runArrow(s, v0, Math.max(v0 + STAIR_ARROW_L + 0.2, v1));
}

/** Colimaçon (3×3, rond) : marches rayonnantes autour du noyau, palier en haut ; flèche de la montée (en bas) ou de la descente (en haut). */
function spiral(s: Pen, end: StairDraw['end']): void {
  const c = s.W / 2, R = c - 0.12, core = 0.24;
  s.circle(c, c, R);
  let d = '';
  for (let a = -60; a <= 240; a += 25) {
    const t = (a * Math.PI) / 180;
    d += s.poly([polar(c, c, core, t), polar(c, c, R, t)], false);
  }
  s.line(d, true);
  s.circle(c, c, core, `fill="${s.ink}"`);
  if (end === 'both') return;
  const pts = arcPts(c, c, R * 0.62, (-40 * Math.PI) / 180, (215 * Math.PI) / 180, 14);
  const run = end === 'bottom' ? pts : [...pts].reverse();
  const tip = run[run.length - 1]!, prev = run[run.length - 2]!;
  const a = Math.atan2(tip[1] - prev[1], tip[0] - prev[0]);
  const head: Pt[] = [polar(tip[0], tip[1], 0.16, a), polar(tip[0], tip[1], 0.4, a + Math.PI * 0.84), polar(tip[0], tip[1], 0.4, a - Math.PI * 0.84)];
  const shaft = s.poly(run.slice(0, -1), false);
  s.path(shaft, `fill="none" stroke="${s.paper}" stroke-width="${f(STAIR_HALO * 1.4)}"`);
  s.path(s.poly(head), `fill="${s.paper}" stroke="${s.paper}" stroke-width="${f(STAIR_HALO)}"`);
  s.line(shaft, false, `stroke-width="${f(s.sw * 2.2)}"`);
  s.path(s.poly(head), `fill="${s.ink}"`);
}

/** Échelle (1×1) : en haut, trappe ouverte (abattant rabattu côté `v < 0`) sur le vide ; en bas, échelle sous la trappe, en pointillés. */
function ladder(s: Pen, end: StairDraw['end']): void {
  if (end === 'bottom') {
    s.path(s.rectD(0.06, 0.06, 0.88, 0.88), `fill="none" stroke-dasharray="0.12 0.08" ${s.thin()}`);
  } else {
    const lid = s.rectD(0.12, -0.74, 0.76, 0.7);
    s.path(lid);
    s.line(s.poly([[0.37, -0.7], [0.37, -0.08]], false) + s.poly([[0.63, -0.7], [0.63, -0.08]], false), true);
    s.path(s.rectD(0.1, 0.06, 0.8, 0.84), `stroke-width="${f(s.sw * 1.5)}"`);
    s.tone(s.rectD(0.1, 0.06, 0.8, 0.84), 0.4);
  }
  const w = `stroke-width="${f(s.sw * 1.4)}"`;
  s.line(s.poly([[0.32, 0.1], [0.32, 0.9]], false) + s.poly([[0.68, 0.1], [0.68, 0.9]], false), false, w);
  s.line([0.3, 0.5, 0.7].map((v) => s.poly([[0.32, v], [0.68, v]], false)).join(''), false, w);
}

/** Puits (2×2) : en haut, gouffre et corde attachée à un piquet au bord ; en bas, éboulis au pied, bout de corde, bord du trou en pointillés. */
function shaft(s: Pen, end: StairDraw['end']): void {
  const n = CHASM_R.length;
  const rim = CHASM_R.map((r, i): Pt => polar(1, 1, r * 1.1, (i / n) * 2 * Math.PI));
  if (end === 'bottom') {
    s.path(s.blobD(rim), `fill="none" stroke-dasharray="0.14 0.1" ${s.thin()}`);
    for (const stone of RUBBLE_STONES) {
      const d = s.poly(stone.map(([u, v]): Pt => [0.45 + u * 1.1, 0.5 + v * 1.1]));
      s.path(d);
      s.tone(d, 0.2);
    }
    s.line(s.poly([[1.25, 0.25], [1.32, 0.5], [1.22, 0.72], [1.36, 0.95]], false), false, `stroke-width="${f(s.sw * 1.3)}"`);
    s.circle(1.4, 1.05, 0.1, 'fill="none"');
    return;
  }
  const d = s.blobD(rim);
  s.path(d).tone(d, 0.45);
  s.tone(s.blobD(rim.map(([u, v]): Pt => [1 + (u - 1) * 0.55, 1 + (v - 1) * 0.55])), 0.35);
  // piquet au bord nord, corde qui pend dans le gouffre
  s.line(s.poly([[1, -0.06], [1.06, 0.3], [0.96, 0.6], [1.04, 0.95]], false), false, `stroke-width="${f(s.sw * 1.3)}"`);
  s.circle(1, -0.06, 0.09, `fill="${s.ink}"`);
}

/** Dessin d'une extrémité d'escalier selon sa forme (spec multi-niveaux §7), dans les 4 styles. */
export function stairSymbolSvg(kind: 'stairs' | 'spiral' | 'ladder' | 'shaft' | 'ramp', d: StairDraw, ink: string, paper: string, stroke: number, rng: Rng | null): string {
  const s = penOver(d.x, d.y, d.w, d.h, OPPOSITE_SIDE[d.dir], ink, paper, stroke, rng);
  switch (kind) {
    case 'stairs': flight(s, d.end, d.landing, false); break;
    case 'ramp': flight(s, d.end, d.landing, true); break;
    case 'spiral': spiral(s, d.end); break;
    case 'ladder': ladder(s, d.end); break;
    case 'shaft': shaft(s, d.end); break;
  }
  return s.toString();
}
