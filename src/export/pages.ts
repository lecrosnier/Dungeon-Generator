import type { Point, Rect } from '../core/geometry';
import { pointKey } from '../core/geometry';
import type { GenerationParams, Level } from '../core/model';
import { shapeBounds, shapeCells } from '../core/shapes';
import { levelName } from '../core/stack';
import { GENERATOR_VERSION } from '../core/version';
import { t } from '../i18n';
import { f } from '../render/fmt';
import { passageCells } from '../render/parts/barricade';

export type PaperId = 'a4' | 'a3' | 'letter';
/** Dimensions en mm, portrait. */
export const PAPERS: Record<PaperId, { w: number; h: number }> = {
  a4: { w: 210, h: 297 },
  a3: { w: 297, h: 420 },
  letter: { w: 215.9, h: 279.4 },
};
export const MARGIN_MM = 6;
export const FOOTER_MM = 4;

export interface PageSpec {
  widthMm: number;
  heightMm: number;
  view: Rect;
  mmPerCell: number;
  drawXmm: number;
  drawYmm: number;
  label: string;
  floorFilter?: ReadonlySet<string>;
  cropMarks: boolean;
}

export type TileSpec = PageSpec & { row: number; col: number };

interface Sheet {
  widthMm: number;
  heightMm: number;
  /** Zone de dessin (hors marges et bande de pied), en mm. */
  areaW: number;
  areaH: number;
}

function sheets(paper: PaperId): Sheet[] {
  const { w, h } = PAPERS[paper];
  const make = (widthMm: number, heightMm: number): Sheet => ({
    widthMm,
    heightMm,
    areaW: widthMm - 2 * MARGIN_MM,
    areaH: heightMm - 2 * MARGIN_MM - FOOTER_MM,
  });
  return [make(w, h), make(h, w)]; // portrait d'abord : prioritaire à égalité
}

function validFrame(frame: Rect): boolean {
  return frame.w > 0 && frame.h > 0;
}

/** Plan MJ : cadre entier, échelle maximale, dessin centré. */
export function gmPage(frame: Rect, paper: PaperId): PageSpec {
  const ok = validFrame(frame);
  let best: { sheet: Sheet; scale: number } | undefined;
  for (const sheet of sheets(paper)) {
    const scale = ok ? Math.min(sheet.areaW / frame.w, sheet.areaH / frame.h) : 1;
    if (!best || scale > best.scale + 1e-9) best = { sheet, scale };
  }
  const { sheet, scale } = best!;
  const drawW = ok ? frame.w * scale : 0;
  const drawH = ok ? frame.h * scale : 0;
  return {
    widthMm: sheet.widthMm,
    heightMm: sheet.heightMm,
    view: frame,
    mmPerCell: scale,
    drawXmm: MARGIN_MM + (sheet.areaW - drawW) / 2,
    drawYmm: MARGIN_MM + (sheet.areaH - drawH) / 2,
    label: t('page.plan'),
    cropMarks: false,
  };
}

function tileLabel(row: number, col: number): string {
  let letters = '';
  let n = row;
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `${letters}${col + 1}`;
}

interface Grid {
  sheet: Sheet;
  cols: number;
  rows: number;
}

function gridFor(sheet: Sheet, cellMm: number): Grid {
  return {
    sheet,
    cols: Math.max(1, Math.floor(sheet.areaW / cellMm)),
    rows: Math.max(1, Math.floor(sheet.areaH / cellMm)),
  };
}

function pageCount(frame: Rect, g: Grid): number {
  return Math.ceil(frame.w / g.cols) * Math.ceil(frame.h / g.rows);
}

function bestGrid(frame: Rect, paper: PaperId, cellMm: number): Grid {
  let best: { g: Grid; n: number } | undefined;
  for (const sheet of sheets(paper)) {
    const g = gridFor(sheet, cellMm);
    const n = pageCount(frame, g);
    if (!best || n < best.n) best = { g, n };
  }
  return best!.g;
}

interface RawTile {
  view: Rect;
  row: number;
  col: number;
}

function cutTiles(frame: Rect, g: Grid): RawTile[] {
  if (!validFrame(frame)) return [];
  const out: RawTile[] = [];
  for (let row = 0, y = frame.y; y < frame.y + frame.h; row++, y += g.rows) {
    for (let col = 0, x = frame.x; x < frame.x + frame.w; col++, x += g.cols) {
      out.push({
        view: { x, y, w: Math.min(g.cols, frame.x + frame.w - x), h: Math.min(g.rows, frame.y + frame.h - y) },
        row,
        col,
      });
    }
  }
  return out;
}

function tileSpec(raw: RawTile, g: Grid, cellMm: number, label: string): TileSpec {
  return {
    widthMm: g.sheet.widthMm,
    heightMm: g.sheet.heightMm,
    view: raw.view,
    mmPerCell: cellMm,
    drawXmm: MARGIN_MM,
    drawYmm: MARGIN_MM,
    label,
    cropMarks: true,
    row: raw.row,
    col: raw.col,
  };
}

/**
 * Grand format : tuiles alignées sur la grille (origine frame.x/frame.y).
 * `tiles` ne contient que les tuiles à imprimer ; les tuiles vides sont dans `omitted` (repères)
 * et `omittedTiles` (cadres, pour le plan d'assemblage).
 */
export function tilePages(
  frame: Rect,
  paper: PaperId,
  cellMm: number,
  isDrawn: (x: number, y: number) => boolean,
): {
  assembly: PageSpec;
  tiles: TileSpec[];
  omitted: string[];
  omittedTiles: { view: Rect; label: string }[];
} {
  const assembly: PageSpec = { ...gmPage(frame, paper), label: t('page.assembly') };
  const g = bestGrid(frame, paper, cellMm);
  const tiles: TileSpec[] = [];
  const omitted: string[] = [];
  const omittedTiles: { view: Rect; label: string }[] = [];
  for (const raw of cutTiles(frame, g)) {
    const label = tileLabel(raw.row, raw.col);
    const { x, y, w, h } = raw.view;
    let drawn = false;
    for (let yy = y; yy < y + h && !drawn; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        if (isDrawn(xx, yy)) {
          drawn = true;
          break;
        }
      }
    }
    if (drawn) tiles.push(tileSpec(raw, g, cellMm, label));
    else {
      omitted.push(label);
      omittedTiles.push({ view: raw.view, label });
    }
  }
  return { assembly, tiles, omitted, omittedTiles };
}

/**
 * Salle + ses portes + cases de couloir à 2 cases ou moins (le long du couloir) de ses portes. Grotte ou zone
 * (3b §6) : elle n'a pas de porte de salle ; on garde les cases de boyau, de galerie, de porte et des zones
 * reliées `open` à 2 cases ou moins d'elle, pour que le sol continue au-delà de sa limite pointillée.
 */
export function roomFloorFilter(level: Level, roomId: number): Set<string> {
  const out = roomFloorCells(level, roomId);
  // passage de 2 cases ou plus coupé par la limite : gardé entier, pour que sa porte et ses planches soient
  // dessinées et fermées sur la page (3b §7.2 ; même règle `onPage` au rendu)
  for (const d of level.doors) {
    if (!d.passage || d.passage.width < 2) continue;
    const cells = passageCells(d).map(pointKey);
    if (cells.some((k) => out.has(k))) for (const k of cells) out.add(k);
  }
  return out;
}

/** Cases de la page d'une salle, avant de compléter les passages coupés. */
function roomFloorCells(level: Level, roomId: number): Set<string> {
  const room = level.rooms.find((r) => r.id === roomId);
  const out = new Set<string>();
  if (!room) return out;
  const cells = new Set(shapeCells(room.shape).map(pointKey));
  for (const k of cells) out.add(k);
  if (room.shape.kind === 'cave') {
    const reach = new Set<string>();
    for (const c of level.corridors) for (const p of c.cells) reach.add(pointKey(p));
    for (const d of level.doors) reach.add(pointKey(d.at));
    for (const c of level.connections) {
      if (c.via.kind !== 'open' || (c.a !== roomId && c.b !== roomId)) continue;
      const other = level.rooms.find((r) => r.id === (c.a === roomId ? c.b : c.a));
      if (other) for (const p of shapeCells(other.shape)) reach.add(pointKey(p));
    }
    let frontier = [...room.shape.cells];
    for (let step = 0; step < 2; step++) {
      const next: Point[] = [];
      for (const p of frontier) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const q = { x: p.x + dx, y: p.y + dy };
          const k = pointKey(q);
          if (reach.has(k) && !out.has(k)) {
            out.add(k);
            next.push(q);
          }
        }
      }
      frontier = next;
    }
    return out;
  }
  const inRoom = (p: Point) => cells.has(pointKey(p));
  const touches = (p: Point) =>
    inRoom(p) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => inRoom({ x: p.x + dx!, y: p.y + dy! }));
  const doors = level.doors.filter((d) => touches(d.at));
  const corridorCells = new Set<string>();
  for (const c of level.corridors) for (const p of c.cells) corridorCells.add(pointKey(p));
  let frontier: Point[] = [];
  for (const d of doors) {
    out.add(pointKey(d.at));
    frontier.push(d.at);
  }
  for (let step = 0; step < 2; step++) {
    const next: Point[] = [];
    for (const p of frontier) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const q = { x: p.x + dx, y: p.y + dy };
        const k = pointKey(q);
        if (corridorCells.has(k) && !out.has(k)) {
          out.add(k);
          next.push(q);
        }
      }
    }
    frontier = next;
  }
  return out;
}

function expand(r: Rect, m: number): Rect {
  return { x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m };
}

/**
 * Cadre d'une page de salle masquée : salle + 2, élargi pour garder chaque case visible (portes hors
 * de la salle, bouts de couloir) à au moins 1 case du bord, afin que le mur qui la ferme soit sur la page.
 */
function maskedFrame(rect: Rect, cells: ReadonlySet<string>): Rect {
  const r = expand(rect, 2);
  let x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
  for (const k of cells) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    x0 = Math.min(x0, x - 1); y0 = Math.min(y0, y - 1);
    x1 = Math.max(x1, x + 2); y1 = Math.max(y1, y + 2);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Titre de la page (ou de la partie `part`) d'une salle ; `levelLabel` (export à plusieurs niveaux, spec multi-niveaux
 * §11) : « Sous-sol 1 — 3. Caserne », sinon « Salle 3 — Caserne ».
 */
function roomLabel(n: number, name: string | undefined, part?: { i: number; total: number }, levelLabel?: string): string {
  if (levelLabel !== undefined) {
    const level = levelLabel;
    if (name) return part ? t('page.levelRoomNamedPart', { level, n, name, ...part }) : t('page.levelRoomNamed', { level, n, name });
    return part ? t('page.levelRoomPart', { level, n, ...part }) : t('page.levelRoom', { level, n });
  }
  if (name) return part ? t('page.roomNamedPart', { n, name, ...part }) : t('page.roomNamed', { n, name });
  return part ? t('page.roomPart', { n, ...part }) : t('page.room', { n });
}

/**
 * Une page par salle (ordre des numéros) ; salle trop grande : paysage, puis tuiles. `levelLabel` : nom du niveau,
 * en tête du titre de chaque page (export à plusieurs niveaux).
 */
export function roomPages(
  level: Level,
  paper: PaperId,
  cellMm: number,
  mask: boolean,
  names?: ReadonlyMap<number, string>,
  levelLabel?: string,
): PageSpec[] {
  const pages: PageSpec[] = [];
  const rooms = [...level.rooms].sort((a, b) => a.id - b.id);
  for (const room of rooms) {
    const name = names?.get(room.id);
    const floorFilter = mask ? roomFloorFilter(level, room.id) : undefined;
    const bounds = shapeBounds(room.shape);
    const frame = floorFilter ? maskedFrame(bounds, floorFilter) : expand(bounds, 2);
    const withFilter = (p: PageSpec): PageSpec => (floorFilter ? { ...p, floorFilter } : p);
    const fit = sheets(paper)
      .map((s) => gridFor(s, cellMm))
      .find((g) => frame.w <= g.cols && frame.h <= g.rows);
    if (fit) {
      pages.push(withFilter(tileSpec({ view: frame, row: 0, col: 0 }, fit, cellMm, roomLabel(room.id, name, undefined, levelLabel))));
      continue;
    }
    const g = bestGrid(frame, paper, cellMm);
    const raws = cutTiles(frame, g);
    raws.forEach((raw, i) => {
      const label = roomLabel(room.id, name, { i: i + 1, total: raws.length }, levelLabel);
      pages.push(withFilter(tileSpec(raw, g, cellMm, label)));
    });
  }
  return pages;
}

/** Calque SVG (unités = cases) : cadre et repère de chaque tuile ; les tuiles omises sont barrées. */
export function assemblyOverlay(tiles: { view: Rect; label: string }[], omitted: string[]): string {
  const skip = new Set(omitted);
  const parts: string[] = [];
  for (const { view: v, label } of tiles) {
    const off = skip.has(label);
    parts.push(
      `<rect x="${f(v.x)}" y="${f(v.y)}" width="${f(v.w)}" height="${f(v.h)}" fill="none" stroke="#c0392b" stroke-width="0.15"${off ? ' stroke-dasharray="0.6 0.4"' : ''}/>`,
    );
    if (off) {
      parts.push(
        `<path d="M${f(v.x)} ${f(v.y)}L${f(v.x + v.w)} ${f(v.y + v.h)}M${f(v.x + v.w)} ${f(v.y)}L${f(v.x)} ${f(v.y + v.h)}" stroke="#c0392b" stroke-width="0.1" opacity="0.5"/>`,
      );
    }
    const size = Math.max(0.5, Math.min(2, v.w / 2, v.h / 2));
    parts.push(
      `<text x="${f(v.x + v.w / 2)}" y="${f(v.y + v.h / 2 + size / 3)}" font-size="${f(size)}" text-anchor="middle" font-family="sans-serif" fill="#c0392b">${label}</text>`,
    );
  }
  return `<g class="assembly">${parts.join('')}</g>`;
}

export function toLatin1(s: string): string {
  let out = '';
  for (const ch of s.replace(/[–—]/g, '-')) {
    const c = ch.codePointAt(0)!;
    // Hors Latin-1 imprimable (contrôles C0, DEL, contrôles C1) : '?'.
    out += c < 0x20 || (c >= 0x7f && c <= 0x9f) || c > 0xff ? '?' : ch;
  }
  return out;
}

function truncate(s: string, max: number): string {
  return Array.from(s).slice(0, max).join('');
}

/** Pied de page ; `level` : nom du niveau, ajouté avant le titre de la page (export à plusieurs niveaux). */
export function footerText(params: GenerationParams, label: string, index: number, total: number, level?: string): string {
  const values = { seed: truncate(params.seed, 40), rooms: params.roomCount, version: GENERATOR_VERSION, label, i: index, total };
  return toLatin1(level === undefined ? t('page.footer', values) : t('page.footerLevel', { ...values, level }));
}

/** Suffixe de fichier d'un niveau : `etage-1`, `rez-de-chaussee`, `sous-sol-1`. */
function levelFileSuffix(floor: number): string {
  return levelName(floor).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Nom du fichier exporté ; `floor` : fichier d'un niveau d'un export à plusieurs niveaux (`…-sous-sol-1.png`). */
export function exportFileName(
  seed: string,
  type: 'plan-mj' | 'grand-format' | 'salles' | 'vtt' | 'plan',
  ext: 'pdf' | 'png' | 'svg',
  floor?: number,
): string {
  const trim = (s: string) => s.replace(/^-+|-+$/g, '');
  const safe = trim(trim(seed.replace(/[^A-Za-z0-9]+/g, '-')).slice(0, 40)) || 'sans-seed';
  return `donjon-${safe}-${type}${floor === undefined ? '' : `-${levelFileSuffix(floor)}`}.${ext}`;
}

/** Noms des fichiers d'un export par niveau : sans suffixe pour un seul niveau, `…-etage-1.png` etc. sinon. */
export function levelFileNames<T extends { floor: number }>(
  files: readonly T[],
  seed: string,
  type: 'vtt' | 'plan',
  ext: 'png' | 'svg',
): (T & { name: string })[] {
  return files.map((file) => ({ ...file, name: exportFileName(seed, type, ext, files.length > 1 ? file.floor : undefined) }));
}
