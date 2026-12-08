import type { Point } from '../../core/geometry';
import { pointKey, rectCells } from '../../core/geometry';
import type { Level } from '../../core/model';

const BG = '#e8e8e8';
const FLOOR = '#ffffff';
const WALL = '#333333';
const DOOR = '#444444';
const ENTRANCE_TINT = '#fbe3c8';
const ACCENT = '#d9480f';

function num(n: number): string {
  return String(Number(n.toFixed(3)));
}

function cellsPath(cells: Point[]): string {
  return cells.map((c) => `M${c.x} ${c.y}h1v1h-1z`).join('');
}

/** Arêtes entre sol et non-sol, fusionnées en segments maximaux. */
function wallPath(floor: Set<string>, cells: Point[]): string {
  const has = (x: number, y: number) => floor.has(`${x},${y}`);
  // Clés : y -> x de départ des arêtes horizontales ; x -> y de départ des arêtes verticales.
  const hEdges = new Map<number, number[]>();
  const vEdges = new Map<number, number[]>();
  const push = (m: Map<number, number[]>, k: number, v: number) => {
    const a = m.get(k);
    if (a) a.push(v);
    else m.set(k, [v]);
  };
  for (const { x, y } of cells) {
    if (!has(x, y - 1)) push(hEdges, y, x);
    if (!has(x, y + 1)) push(hEdges, y + 1, x);
    if (!has(x - 1, y)) push(vEdges, x, y);
    if (!has(x + 1, y)) push(vEdges, x + 1, y);
  }
  // Deux arêtes sol/non-sol voisines partagent le même côté (sol au même côté) ; un
  // trait fusionné qui mélangerait les deux côtés reste correct visuellement.
  const merge = (m: Map<number, number[]>, line: (k: number, a: number, b: number) => string) => {
    const out: string[] = [];
    for (const k of [...m.keys()].sort((a, b) => a - b)) {
      const vs = [...new Set(m.get(k)!)].sort((a, b) => a - b);
      let start = vs[0]!;
      let prev = start;
      for (const v of vs.slice(1)) {
        if (v !== prev + 1) {
          out.push(line(k, start, prev + 1));
          start = v;
        }
        prev = v;
      }
      out.push(line(k, start, prev + 1));
    }
    return out;
  };
  return [
    ...merge(hEdges, (y, a, b) => `M${a} ${y}H${b}`),
    ...merge(vEdges, (x, a, b) => `M${x} ${a}V${b}`),
  ].join('');
}

export function renderPreview(level: Level): string {
  const { bounds: b } = level;
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}">`,
    `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${BG}"/>`,
  );

  const floor = new Set<string>();
  const cells: Point[] = [];
  const add = (c: Point) => {
    const k = pointKey(c);
    if (!floor.has(k)) {
      floor.add(k);
      cells.push(c);
    }
  };

  for (const r of level.rooms) {
    const rc = rectCells(r.shape.rect);
    rc.forEach(add);
    const entrance = r.role === 'entrance';
    out.push(
      `<path class="${entrance ? 'floor room-entrance' : 'floor'}" fill="${entrance ? ENTRANCE_TINT : FLOOR}" d="${cellsPath(rc)}"/>`,
    );
  }
  for (const c of level.corridors) {
    c.cells.forEach(add);
    out.push(`<path class="floor" fill="${FLOOR}" d="${cellsPath(c.cells)}"/>`);
  }
  // Les cases de porte sont praticables : fond blanc sous la marque de porte.
  const doorCells = level.doors.map((d) => d.at);
  doorCells.forEach(add);
  if (doorCells.length > 0) out.push(`<path class="floor" fill="${FLOOR}" d="${cellsPath(doorCells)}"/>`);

  out.push(
    `<path class="wall-edge" fill="none" stroke="${WALL}" stroke-width="0.12" stroke-linecap="square" d="${wallPath(floor, cells)}"/>`,
  );

  for (const d of level.doors) {
    // 'h' : porte dans un mur horizontal (côté n/s) -> marque large et basse.
    const w = d.orientation === 'h' ? 0.8 : 0.3;
    const h = d.orientation === 'h' ? 0.3 : 0.8;
    const x = d.at.x + 0.5 - w / 2;
    const y = d.at.y + 0.5 - h / 2;
    const cls = d.outside ? 'door door-outside' : 'door';
    out.push(
      `<rect class="${cls}" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="${d.outside ? ACCENT : DOOR}"/>`,
    );
  }

  for (const r of level.rooms) {
    const { x, y, w, h } = r.shape.rect;
    out.push(
      `<text class="room-number" x="${num(x + w / 2)}" y="${num(y + h / 2)}" font-size="1.2" font-family="sans-serif" text-anchor="middle" dominant-baseline="central" fill="${r.role === 'entrance' ? ACCENT : WALL}">${r.id}</text>`,
    );
  }

  out.push('</svg>');
  return out.join('');
}
