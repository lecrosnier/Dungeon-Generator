import type { Rng } from '../../core/rng';
import type { PlacedProp } from '../../decor/place';
import type { WebAnchor } from '../../decor/states';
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

export const SYMBOLS: Record<PropId, PropDraw> = {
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
      s.dot(u, v, 0.045);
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
};

/** Axes d'un angle de case : coin, puis directions des deux murs vers l'intérieur de la case. */
const WEB_AXES = {
  nw: { c: [0, 0], ex: [1, 0], ey: [0, 1] },
  ne: { c: [1, 0], ex: [-1, 0], ey: [0, 1] },
  sw: { c: [0, 1], ex: [1, 0], ey: [0, -1] },
  se: { c: [1, 1], ex: [-1, 0], ey: [0, -1] },
} as const;
/** Rayons des fils tendus de la toile, et angles (radians) de ses rayons depuis le mur `ex`. */
const WEB_RINGS = [0.28, 0.5, 0.72];
const WEB_SPOKES = [0, Math.PI / 8, Math.PI / 4, (3 * Math.PI) / 8, Math.PI / 2];
const WEB_REACH = 0.9;

/**
 * Toile d'araignée dans l'angle `corner` de la case `(x, y)` (spec §6.3) : des rayons partant du coin et trois
 * fils tendus qui fléchissent vers le coin, au trait fin, sans remplissage. `rng` (styles encrés) décale un peu
 * les rayons et les fils.
 */
export function webSvg(a: WebAnchor, ink: string, stroke: number, rng: Rng | null): string {
  const { c, ex, ey } = WEB_AXES[a.corner];
  const cx = a.x + c[0], cy = a.y + c[1];
  const jit = (k: number) => (rng ? (rng.next() - 0.5) * 2 * k : 0);
  const spokes = WEB_SPOKES.map((t, i) => (i === 0 || i === WEB_SPOKES.length - 1 ? t : t + jit(0.08)));
  const at = (r: number, t: number): string =>
    `${f(cx + r * (Math.cos(t) * ex[0] + Math.sin(t) * ey[0]))} ${f(cy + r * (Math.cos(t) * ex[1] + Math.sin(t) * ey[1]))}`;
  let d = '';
  for (const t of spokes.slice(1, -1)) d += `M${at(0, 0)}L${at(WEB_REACH, t)}`;
  for (const r0 of WEB_RINGS) {
    const rs = spokes.map(() => r0 + jit(0.03));
    d += `M${at(rs[0]!, spokes[0]!)}`;
    for (let i = 1; i < spokes.length; i++) {
      // fil tendu entre deux rayons, qui fléchit vers le coin
      const tm = (spokes[i - 1]! + spokes[i]!) / 2, rm = ((rs[i - 1]! + rs[i]!) / 2) * 0.82;
      d += `Q${at(rm, tm)} ${at(rs[i]!, spokes[i]!)}`;
    }
  }
  return `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${f(stroke * 0.6)}" stroke-opacity="0.85" stroke-linecap="round"/>`;
}
