// SPIKE jetable v2 : style "plan OSR encré à la main" — aucun test, ne pas réutiliser tel quel.
import { writeFileSync } from 'node:fs';
import { generate } from '/home/louis/code/dungeon_generator/src/gen/generate';
import { normalizeParams } from '/home/louis/code/dungeon_generator/src/core/params';
import { Rng } from '/home/louis/code/dungeon_generator/src/core/rng';
import type { Level } from '/home/louis/code/dungeon_generator/src/core/model';

const f = (n: number) => (Math.round(n * 100) / 100).toString();
type Opts = { hatch: 'chaos' | 'woven'; grid: 'dots' | 'dashes' | 'hex' | 'none'; rockTone: boolean };

function render(level: Level, seed: string, o: Opts): string {
  const rng = new Rng(seed).fork('render');
  const k = (x: number, y: number) => `${x},${y}`;
  const floor = new Set<string>(), roomCell = new Set<string>();
  for (const r of level.rooms) {
    const { x, y, w, h } = r.shape.rect;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { floor.add(k(i, j)); roomCell.add(k(i, j)); }
  }
  for (const c of level.corridors) for (const p of c.cells) floor.add(k(p.x, p.y));
  for (const d of level.doors) floor.add(k(d.at.x, d.at.y));
  const isF = (x: number, y: number) => floor.has(k(x, y));
  const cells = [...floor].map(s => s.split(',').map(Number) as [number, number]);
  const minX = Math.min(...cells.map(c => c[0])), maxX = Math.max(...cells.map(c => c[0]));
  const minY = Math.min(...cells.map(c => c[1])), maxY = Math.max(...cells.map(c => c[1]));
  const M = 3, vx = minX - M, vy = minY - M, vw = maxX - minX + 1 + 2 * M, vh = maxY - minY + 1 + 2 * M;

  // --- contours fermés (évite les "nœuds" aux angles) ---
  const next = new Map<string, [number, number]>();
  const add = (ax: number, ay: number, bx: number, by: number) => next.set(k(ax, ay), [bx, by]);
  for (const [x, y] of cells) {
    if (!isF(x, y - 1)) add(x, y, x + 1, y);
    if (!isF(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!isF(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!isF(x - 1, y)) add(x, y + 1, x, y);
  }
  const loops: [number, number][][] = [];
  const seen = new Set<string>();
  for (const start of [...next.keys()].sort()) {
    if (seen.has(start)) continue;
    const loop: [number, number][] = [];
    let cur = start;
    while (!seen.has(cur)) {
      seen.add(cur);
      const p = cur.split(',').map(Number) as [number, number];
      loop.push(p);
      const n = next.get(cur); if (!n) break;
      cur = k(n[0], n[1]);
    }
    // garder seulement les sommets d'angle
    const corners = loop.filter((p, i) => {
      const a = loop[(i - 1 + loop.length) % loop.length]!, b = loop[(i + 1) % loop.length]!;
      return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
    });
    loops.push(corners);
  }
  const jit = () => (rng.next() - 0.5) * 0.09;
  let wall = '';
  for (const lp of loops) {
    const pts: string[] = [];
    for (let i = 0; i < lp.length; i++) {
      const a = lp[i]!, b = lp[(i + 1) % lp.length]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.max(1, Math.round(len / 0.8));
      for (let s = 0; s < n; s++) {
        const t = s / n; const j = s === 0 ? jit() * 0.5 : jit();
        const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
        pts.push(`${f(a[0] + (b[0] - a[0]) * t + nx * j)} ${f(a[1] + (b[1] - a[1]) * t + ny * j)}`);
      }
    }
    wall += `M${pts.join('L')}Z`;
  }

  // --- style "tissé" : une tuile de traits parallèles par case, coins décalés partagés entre tuiles ---
  const vj = new Map<string, [number, number]>();
  const vert = (i: number, j: number): [number, number] => {
    const key = k(i, j);
    if (!vj.has(key)) { const r = new Rng(`${seed}:v:${key}`); vj.set(key, [i + (r.next() - 0.5) * 0.45, j + (r.next() - 0.5) * 0.45]); }
    return vj.get(key)!;
  };
  const clip = (poly: [number, number][], p0: [number, number], d: [number, number]): [number, number] | null => {
    let t0 = -3, t1 = 3;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
      const nx = b[1] - a[1], ny = -(b[0] - a[0]); // normale (polygone horaire en coordonnées écran)
      const num = nx * (a[0] - p0[0]) + ny * (a[1] - p0[1]), den = nx * d[0] + ny * d[1];
      if (Math.abs(den) < 1e-9) { if (num < 0) return null; continue; }
      const t = num / den;
      if (den < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
    return t0 < t1 ? [t0, t1] : null;
  };
  const wovenPatch = (x: number, y: number): string => {
    let poly = [vert(x, y), vert(x + 1, y), vert(x + 1, y + 1), vert(x, y + 1)];
    const area = poly.reduce((s, a, i) => { const b = poly[(i + 1) % 4]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
    if (area < 0) poly = poly.reverse();
    const cx = x + 0.5, cy = y + 0.5;
    const a = rng.next() * Math.PI, d: [number, number] = [Math.cos(a), Math.sin(a)], nrm = [-d[1], d[0]];
    let s = '';
    for (let off = -0.95; off <= 0.95; off += 0.18) {
      const p0: [number, number] = [cx + nrm[0]! * off, cy + nrm[1]! * off];
      const t = clip(poly, p0, d); if (!t) continue;
      const shrink = -0.04; // léger débord : pas de joint blanc entre deux tuiles
      if (t[1] - t[0] < 0.12) continue;
      s += `M${f(p0[0] + d[0] * (t[0] + shrink))} ${f(p0[1] + d[1] * (t[0] + shrink))}L${f(p0[0] + d[0] * (t[1] - shrink))} ${f(p0[1] + d[1] * (t[1] - shrink))}`;
    }
    return s;
  };

  // --- bande de roche hachurée, dense, bord extérieur irrégulier ---
  let hatch = '', tone = '';
  const distOf = (x: number, y: number) => {
    let d = 9;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (isF(x + dx, y + dy)) d = Math.min(d, Math.max(Math.abs(dx), Math.abs(dy)));
    return d;
  };
  // Zones de roche à plus de 2 cases du sol : on ne comble que les petites poches fermées
  // (≤ MAX_POCKET cases). Les grandes poches et l'extérieur restent blancs, bord irrégulier.
  const MAX_POCKET = 6;
  const outside = new Set<string>(), visited = new Set<string>();
  for (let y0 = vy; y0 < vy + vh; y0++) for (let x0 = vx; x0 < vx + vw; x0++) {
    if (visited.has(k(x0, y0)) || isF(x0, y0) || distOf(x0, y0) < 3) continue;
    const comp: string[] = []; let touchesBorder = false;
    const stack: [number, number][] = [[x0, y0]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (x < vx || y < vy || x >= vx + vw || y >= vy + vh) { touchesBorder = true; continue; }
      if (visited.has(k(x, y)) || distOf(x, y) < 3) continue;
      visited.add(k(x, y)); comp.push(k(x, y));
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    if (touchesBorder || comp.length > MAX_POCKET) for (const c of comp) outside.add(c);
  }
  const touchesOutside = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => outside.has(k(x + dx!, y + dy!)));
  for (let y = vy; y < vy + vh; y++) for (let x = vx; x < vx + vw; x++) {
    if (isF(x, y)) continue;
    const d = distOf(x, y);
    if (o.hatch === 'woven') {
      // tissé : roche pleine partout entre les salles ; seul le bord extérieur est irrégulier
      const enclosed = d >= 3 && !outside.has(k(x, y));
      const keep = d === 1 || enclosed || (d === 2 && (!touchesOutside(x, y) || rng.chance(0.55)));
      if (!keep) continue;
    } else if (!(d === 1 || (d === 2 && rng.chance(0.6)))) continue;
    tone += `M${f(x + 0.5 - 0.85)} ${f(y + 0.5)}a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0`;
    if (o.hatch === 'woven') { hatch += wovenPatch(x, y); continue; }
    for (let c = 0; c < 3; c++) {
      const cx = x + rng.next(), cy = y + rng.next();
      const a = rng.next() * Math.PI, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
      const n = rng.int(4, 7), sp = 0.11, len = 0.6 + rng.next() * 0.5;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * sp, l = len * (0.75 + rng.next() * 0.35);
        hatch += `M${f(cx + px * off - ux * l / 2)} ${f(cy + py * off - uy * l / 2)}l${f(ux * l)} ${f(uy * l)}`;
      }
    }
  }

  let floorPath = '';
  for (const [x, y] of cells) floorPath += `M${x - 0.03} ${y - 0.03}h1.06v1.06h-1.06z`;

  // --- grille ---
  let grid = '', gridAttr = '';
  if (o.grid === 'dots' || o.grid === 'dashes') {
    for (let x = vx; x <= vx + vw; x++) grid += `M${x} ${vy}V${vy + vh}`;
    for (let y = vy; y <= vy + vh; y++) grid += `M${vx} ${y}H${vx + vw}`;
    gridAttr = o.grid === 'dots' ? 'stroke="#444" stroke-width="0.05" stroke-dasharray="0.01 0.2" stroke-linecap="round"'
      : 'stroke="#777" stroke-width="0.035" stroke-dasharray="0.35 0.15"';
  } else if (o.grid === 'hex') {
    const r = 0.58, w = Math.sqrt(3) * r;
    for (let row = 0; row * 1.5 * r < vh + 2; row++) for (let col = -1; col * w < vw + 2; col++) {
      const cx = vx + col * w + (row % 2 ? w / 2 : 0), cy = vy + row * 1.5 * r;
      grid += 'M' + [0, 1, 2, 3, 4, 5, 6].map(i => { const a = Math.PI / 6 + i * Math.PI / 3; return `${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))}`; }).join('L');
    }
    gridAttr = 'stroke="#888" stroke-width="0.03"';
  }

  // --- petits débris au sol ---
  let debris = '';
  for (const [x, y] of cells) {
    if (!roomCell.has(k(x, y))) continue;
    if (rng.chance(0.07)) debris += `<circle cx="${f(x + 0.2 + rng.next() * 0.6)}" cy="${f(y + 0.2 + rng.next() * 0.6)}" r="${f(0.06 + rng.next() * 0.08)}"/>`;
    if (rng.chance(0.05)) debris += `<circle cx="${f(x + rng.next())}" cy="${f(y + rng.next())}" r="0.03" fill="#111"/>`;
  }

  // --- portes : bloc encadré dans l'ouverture ---
  let doors = '';
  for (const d of level.doors) {
    // tracé dans le repère d'une porte 'h' (mur horizontal), puis tourné de 90° pour 'v'
    const g = d.orientation === 'h' ? '' : ' transform="rotate(90 0.5 0.5)"';
    doors += `<g transform="translate(${d.at.x} ${d.at.y})"><g${g}>`
      + `<rect x="0.02" y="0.14" width="0.17" height="0.72" fill="#000"/><rect x="0.82" y="0.14" width="0.17" height="0.72" fill="#000"/>`
      + `<rect x="0.16" y="0.24" width="0.68" height="0.52" fill="#fff" stroke="#000" stroke-width="0.08"/>`
      + `<path d="M0.2 0.5H0.8" stroke="#000" stroke-width="0.045"/>`
      + `</g></g>`;
  }

  // --- numéros en cartouche ---
  const nums = level.rooms.map(r => {
    const { x, y, w, h } = r.shape.rect; const cx = x + w / 2, cy = y + h / 2;
    const bw = r.id >= 10 ? 1.3 : 0.95;
    return `<rect x="${f(cx - bw / 2)}" y="${f(cy - 0.45)}" width="${bw}" height="0.9" fill="#fff" stroke="#111" stroke-width="0.08"/><text x="${f(cx)}" y="${f(cy + 0.03)}">${r.id}</text>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw * 26}" height="${vh * 26}">
<defs><clipPath id="fl"><path d="${floorPath}"/></clipPath></defs>
<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fff"/>
${o.rockTone ? `<path d="${tone}" fill="#c9c9c9"/>` : ''}
<path d="${hatch}" stroke="#111" stroke-width="${o.hatch === 'woven' ? 0.085 : 0.055}" stroke-linecap="round" fill="none"/>
<path d="${floorPath}" fill="#fff"/>
<path d="${grid}" clip-path="url(#fl)" fill="none" ${gridAttr}/>
<g fill="none" stroke="#111" stroke-width="0.045">${debris}</g>
<path d="${wall}" fill="none" stroke="#000" stroke-width="0.3" stroke-linejoin="round" stroke-linecap="round"/>
${doors}
<g font-family="'Arial Black', 'Helvetica Neue', Arial, sans-serif" font-weight="900" font-size="0.62" fill="#111" text-anchor="middle" dominant-baseline="central">${nums}</g>
</svg>`;
}

const out = process.argv[2]!;
for (const [name, p, o] of [
  ['v3-chaotique-blanc-pointilles', { roomCount: 12 }, { hatch: 'chaos', grid: 'dots', rockTone: false }],
  ['v3-chaotique-gris-tirets', { roomCount: 12, entrance: 'center', connectionPreference: 'direct' }, { hatch: 'chaos', grid: 'dashes', rockTone: true }],
  ['v3-tisse-blanc-pointilles', { roomCount: 12 }, { hatch: 'woven', grid: 'dots', rockTone: false }],
  ['v3-tisse-gris-tirets', { roomCount: 12, entrance: 'center', connectionPreference: 'direct' }, { hatch: 'woven', grid: 'dashes', rockTone: true }],
  ['v3-tisse-grand-donjon', { roomCount: 30, loopRate: 0.25 }, { hatch: 'woven', grid: 'dots', rockTone: false }],
] as const) {
  const params = normalizeParams({ seed: 'spike', ...p });
  writeFileSync(`${out}/${name}.svg`, render(generate(params).levels[0]!, params.seed, o as Opts));
}
