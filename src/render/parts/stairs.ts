import { OPPOSITE_SIDE, pointKey, rectCells, rectInside, rectsOverlap, sameRect, type Rect, type Side } from '../../core/geometry';
import type { Door, Level } from '../../core/model';
import { Rng } from '../../core/rng';
import { shapeCells } from '../../core/shapes';
import { levelName, type DungeonStack, type Stairway } from '../../core/stack';
import { stairKind, type StairKind } from '../../core/stackOps';
import { stairRooms } from '../../decor/assign';
import { floorOwners } from '../../decor/openings';
import { t } from '../../i18n';
import { stairSymbolSvg, type StairDraw } from '../decor/symbols';
import { f } from '../fmt';
import { LABEL_FONT_FAMILY } from '../fontData';
import type { RenderStyle, StylePalette } from '../styles';
import type { StairDecor } from './decor';
import { labelRect } from './labels';

/**
 * Extrémité d'un escalier sur le niveau rendu (spec multi-niveaux §7, §8) : zones 3×3 (deux en miroir pour
 * l'escalier d'honneur), lettre de l'escalier (`label` : « A »), forme (déduite du niveau du haut, `stairKind`),
 * extrémité (`top` : le niveau rendu est le niveau du haut, l'escalier descend) et niveau d'arrivée (`target`).
 */
export interface StairEnd {
  at: Rect[];
  label: string;
  kind: StairKind;
  end: 'top' | 'bottom';
  target: number;
  /** L'escalier est un colimaçon (`Stairway.spiral`, fixé à sa création) : il peut partager sa zone avec un autre. */
  spiral?: true;
}

/**
 * Extrémités sur le niveau `floor` des escaliers `stairways` de la pile (ceux que `generateStack` a respectés) :
 * `top` si `floor` est leur niveau du haut, `bottom` s'il est leur niveau du bas ; forme d'après le niveau du haut.
 */
export function stairEnds(stack: DungeonStack, stairways: readonly Stairway[], floor: number): StairEnd[] {
  const spec = (f: number) => stack.levels.find((l) => l.floor === f)!;
  return stairways.flatMap((s): StairEnd[] => {
    const flag = s.spiral ? { spiral: true as const } : {};
    if (s.upper === floor) return [{ at: s.at, label: s.id, kind: stairKind(spec(s.upper)), end: 'top', target: s.lower, ...flag }];
    if (s.lower === floor) return [{ at: s.at, label: s.id, kind: stairKind(spec(s.upper)), end: 'bottom', target: s.upper, ...flag }];
    return [];
  });
}

/**
 * Salles qui ouvrent sur un escalier descendant du niveau (spec §6.2) : préférence de fonction du décor rendu, à
 * reprendre partout où un nom de salle est montré (menu, légende, pages de salle) pour qu'il soit celui du décor.
 */
export function downStairRooms(level: Level, stairs: readonly StairEnd[]): number[] {
  return stairRooms(level, stairs.filter((s) => s.end === 'top').flatMap((s) => s.at));
}

/** Salles dont le sol touche une zone d'escalier (des piliers pourraient la couvrir). */
export function stairZoneRooms(level: Level, stairs: readonly StairEnd[]): Set<number> {
  const owners = floorOwners(level);
  const ids = new Set(level.rooms.map((r) => r.id));
  const out = new Set<number>();
  for (const z of stairs.flatMap((s) => s.at)) {
    for (const c of rectCells(z)) {
      const id = owners.get(pointKey(c));
      if (id !== undefined && ids.has(id)) out.add(id);
    }
  }
  return out;
}

/** Symbole dessiné dans une zone : toutes les extrémités qui la partagent (colimaçon d'un niveau du milieu de tour). */
interface StairSymbol {
  kind: StairKind;
  zone: Rect;
  draw: StairDraw;
  ends: StairEnd[];
}

/** Disposition des escaliers d'un niveau : symboles, étiquettes, numéros de salle déplacés, cages redessinées. */
export interface StairLayout {
  symbols: StairSymbol[];
  labels: { end: StairEnd; rect: Rect; zone: Rect }[];
  /** Cartouches des numéros qu'une zone d'escalier recouvrait, déplacés dans leur salle. */
  roomLabels: Map<number, Rect>;
  /** Cages d'escalier (`Room.stairs`) qui sont une zone : leur escalier ordinaire n'est pas dessiné. */
  cages: Set<number>;
  decor: StairDecor;
}

const SIDES: readonly Side[] = ['n', 'w', 's', 'e'];
/** Étiquette « A▼ » : hauteur, largeur par caractère de la lettre, place du triangle et marges ; écart aux autres cartouches. */
const TAG_H = 0.8;
const TAG_CHAR = 0.42;
const TAG_TRI = 0.42;
const TAG_PAD = 0.3;
const TAG_GAP = 0.05;
/** Anneaux de places essayés autour d'une zone pour une étiquette (une case de plus à chaque anneau). */
const TAG_RINGS = 6;
/** Marge autour d'un numéro déplacé, laissée libre par le décor (comme `labelCells`). */
const LABEL_MARGIN = 0.5;

/** Cases juste dehors du côté `side` de `r`. */
function outside(r: Rect, side: Side): { x: number; y: number }[] {
  switch (side) {
    case 'n': return Array.from({ length: r.w }, (_, i) => ({ x: r.x + i, y: r.y - 1 }));
    case 's': return Array.from({ length: r.w }, (_, i) => ({ x: r.x + i, y: r.y + r.h }));
    case 'w': return Array.from({ length: r.h }, (_, i) => ({ x: r.x - 1, y: r.y + i }));
    case 'e': return Array.from({ length: r.h }, (_, i) => ({ x: r.x + r.w, y: r.y + i }));
  }
}

const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const centred = (cx: number, cy: number, w: number, h: number): Rect => ({ x: cx - w / 2, y: cy - h / 2, w, h });

/** Cases (entières) touchées par un rectangle quelconque. */
function touched(r: Rect): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = Math.floor(r.y); y < Math.ceil(r.y + r.h); y++) for (let x = Math.floor(r.x); x < Math.ceil(r.x + r.w); x++) out.push({ x, y });
  return out;
}

/**
 * Disposition des escaliers `stairs` sur `level` (spec multi-niveaux §6.1, §7, §8) :
 * - un symbole par zone, une seule fois pour deux colimaçons qui la partagent (seuls à pouvoir la partager : marque
 *   `spiral` des deux escaliers, alors dessinés en colimaçon, sinon forme `spiral` des deux extrémités) ; forme
 *   selon `kind` : volée de 3×3 dans une cage (`Room.stairs` de la taille de la zone, marche depuis sa porte) ou
 *   pour chaque zone d'un escalier d'honneur (volées symétriques vers le palier commun, côté axe), volée ou rampe
 *   de 2×3 contre le mur le plus plein de la zone ailleurs (dessinée dans la salle, sans cage), colimaçon 3×3,
 *   échelle 1×1 et puits 2×2 au centre ;
 * - le numéro d'une salle qu'une zone recouvre est déplacé dans sa salle (`movedLabel`), celui de la pièce ronde d'un
 *   colimaçon compris (sur son bord) ;
 * - chaque extrémité porte son étiquette sur chacune de ses zones, près d'elle : dans la zone hors du symbole, sinon
 *   sur le sol autour, de plus en plus loin, jamais sur un numéro de salle, une porte ni une autre étiquette.
 */
export function stairLayout(level: Level, stairs: readonly StairEnd[]): StairLayout {
  const owners = floorOwners(level);
  const symbols: StairSymbol[] = [];
  for (const end of stairs) {
    for (const zone of end.at) {
      // seuls deux colimaçons partagent un symbole : marqués `spiral` tous deux (dessiné en colimaçon, quelle que soit
      // la forme actuelle du lieu), ou, lien d'avant sans marque, dessinés tous deux en colimaçon
      const g = symbols.find((s) => sameRect(s.zone, zone)
        && ((end.spiral && s.ends.every((e) => e.spiral)) || (end.kind === 'spiral' && s.kind === 'spiral')));
      if (g) {
        if (end.spiral && g.ends.every((e) => e.spiral)) g.kind = 'spiral';
        g.ends.push(end);
      } else symbols.push({ kind: end.kind, zone, draw: { ...zone, dir: 's', end: end.end }, ends: [end] });
    }
  }
  const cages = new Set<number>();
  for (const g of symbols) {
    const ends = new Set(g.ends.map((e) => e.end));
    const end = ends.size > 1 ? 'both' : g.ends[0]!.end;
    // cage d'un bâtiment (la zone même) ou pièce ronde d'un colimaçon (la zone et son anneau)
    const cage = level.rooms.find((r) => r.stairs && rectInside(g.zone, r.shape.rect));
    if (cage) cages.add(cage.id);
    g.draw = { ...symbolRect(g, cage !== undefined, owners), end };
  }
  const zones = symbols.map((g) => g.zone);
  const roomLabels = new Map<number, Rect>();
  for (const room of level.rooms) {
    // une cage de la taille de la zone garde son numéro au centre (il ne peut pas en sortir)
    if (room.stairs && zones.some((z) => sameRect(z, room.shape.rect))) continue;
    const lr = labelRect(room);
    if (!zones.some((z) => rectsOverlap(z, lr))) continue;
    roomLabels.set(room.id, movedLabel(shapeCells(room.shape), lr, zones));
  }
  const numbers = level.rooms.map((r) => roomLabels.get(r.id) ?? labelRect(r));
  const doors = level.doors.map(doorRect);
  const labels: StairLayout['labels'] = [];
  for (const g of symbols) {
    for (const end of g.ends) {
      const rect = tagRect(g, end, owners, numbers, labels.map((l) => l.rect), symbols, doors);
      labels.push({ end, rect, zone: g.zone });
    }
  }
  return { symbols, labels, roomLabels, cages, decor: stairDecor(level, stairs, zones, roomLabels) };
}

/** Rectangle dessiné et sens de la marche du symbole d'une zone. */
function symbolRect(g: StairSymbol, cage: boolean, owners: ReadonlyMap<string, number>): Omit<StairDraw, 'end'> {
  const z = g.zone;
  const first = g.ends[0]!;
  if (g.kind === 'ladder') return { x: z.x + 1, y: z.y + 1, w: 1, h: 1, dir: 's' };
  if (g.kind === 'shaft') return { x: z.x + 0.5, y: z.y + 0.5, w: 2, h: 2, dir: 's' };
  if (g.kind === 'spiral') return { ...z, dir: 's' };
  const twin = first.at.length === 2 ? first.at.find((r) => !sameRect(r, z)) : undefined;
  if (twin) {
    // escalier d'honneur : chaque volée monte vers le palier commun, du côté de l'axe de symétrie
    const toAxis: Side = twin.y === z.y ? (twin.x > z.x ? 'e' : 'w') : twin.y > z.y ? 's' : 'n';
    const up = first.end === 'bottom';
    return { ...z, dir: up ? toAxis : OPPOSITE_SIDE[toAxis], landing: up ? 'far' : 'near' };
  }
  const roomId = owners.get(pointKey({ x: z.x + 1, y: z.y + 1 }));
  if (cage) {
    // cage : on entre par sa porte et on marche vers le fond
    const door = SIDES.find((s) => outside(z, s).some((c) => owners.has(pointKey(c))));
    return { ...z, dir: door ? OPPOSITE_SIDE[door] : 's' };
  }
  // volée de 2×3 contre le mur le plus plein de la zone, le long de ce mur, vers un angle s'il y en a un
  const wall = (c: { x: number; y: number }) => owners.get(pointKey(c)) !== roomId;
  const count = (s: Side) => outside(z, s).filter(wall).length;
  const back = SIDES.reduce((a, b) => (count(b) > count(a) ? b : a));
  const strip: Rect = back === 'n' ? { x: z.x, y: z.y, w: 3, h: 2 } : back === 's' ? { x: z.x, y: z.y + 1, w: 3, h: 2 }
    : back === 'w' ? { x: z.x, y: z.y, w: 2, h: 3 } : { x: z.x + 1, y: z.y, w: 2, h: 3 };
  const along: [Side, Side] = back === 'n' || back === 's' ? ['e', 'w'] : ['s', 'n'];
  const dir = along.find((s) => outside(strip, s).every(wall)) ?? along[0];
  return { ...strip, dir };
}

/** Aire commune de deux rectangles. */
const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Cartouche d'un numéro déplacé, centré sur une case de sa salle, la plus proche de sa place : hors des zones et de
 * leur anneau d'une case (laissé libre par le décor), sinon hors des zones, sinon celle qui les recouvre le moins.
 */
function movedLabel(cells: readonly { x: number; y: number }[], lr: Rect, zones: readonly Rect[]): Rect {
  const inRoom = new Set(cells.map(pointKey));
  const cx = lr.x + lr.w / 2, cy = lr.y + lr.h / 2;
  const sorted = [...cells].sort((a, b) => Math.hypot(a.x + 0.5 - cx, a.y + 0.5 - cy) - Math.hypot(b.x + 0.5 - cx, b.y + 0.5 - cy) || a.y - b.y || a.x - b.x);
  const all = sorted.map((c) => centred(c.x + 0.5, c.y + 0.5, lr.w, lr.h));
  const fits = all.filter((r) => touched(r).every((p) => inRoom.has(pointKey(p))));
  const pool = fits.length > 0 ? fits : all;
  const covered = (r: Rect, m: number) => zones.reduce((n, z) => n + overlapArea(grow(z, m), r), 0);
  return pool.find((r) => covered(r, 1) === 0)
    ?? pool.find((r) => covered(r, 0) === 0)
    ?? pool.reduce((best, r) => (covered(r, 0) < covered(best, 0) ? r : best));
}

/** Largeur de l'étiquette d'une extrémité. */
const tagWidth = (end: StairEnd) => TAG_PAD + TAG_CHAR * end.label.length + TAG_TRI;

/** Cases dessinées d'une porte : sa case, ou toutes celles d'un emplacement de passage (comme `doorsSvg`). */
function doorRect(d: Door): Rect {
  const span = d.passage?.width ?? 1;
  return d.orientation === 'h' ? { x: d.at.x, y: d.at.y, w: span, h: 1 } : { x: d.at.x, y: d.at.y, w: 1, h: span };
}

/** Place de l'étiquette d'une extrémité près de la zone de `g` (voir `stairLayout`). */
function tagRect(
  g: StairSymbol, end: StairEnd, owners: ReadonlyMap<string, number>, numbers: readonly Rect[], tags: readonly Rect[],
  symbols: readonly StairSymbol[], doors: readonly Rect[],
): Rect {
  const z = g.zone, w = tagWidth(end), h = TAG_H;
  const cx = z.x + z.w / 2, cy = z.y + z.h / 2;
  const inside = [[cx, z.y + z.h - 0.5], [cx, z.y + 0.5], [z.x + w / 2 + 0.05, cy], [z.x + z.w - w / 2 - 0.05, cy]];
  // autour de la zone, à distance croissante : côtés puis coins
  const around = (k: number) => [
    [cx, z.y - h / 2 - 0.1 - k], [cx, z.y + z.h + h / 2 + 0.1 + k], [z.x - w / 2 - 0.1 - k, cy], [z.x + z.w + w / 2 + 0.1 + k, cy],
    [z.x - w / 2 - k, z.y - h / 2 - k], [z.x + z.w + w / 2 + k, z.y - h / 2 - k],
    [z.x - w / 2 - k, z.y + z.h + h / 2 + k], [z.x + z.w + w / 2 + k, z.y + z.h + h / 2 + k],
  ];
  const free = (r: Rect) => !numbers.some((n) => rectsOverlap(grow(n, TAG_GAP), r)) && !tags.some((x) => rectsOverlap(grow(x, TAG_GAP), r))
    && !doors.some((d) => rectsOverlap(d, r));
  const offSymbols = (r: Rect) => symbols.every((s) => !rectsOverlap(symbolBounds(s), r));
  const onFloor = (r: Rect) => touched(r).every((c) => owners.has(pointKey(c)));
  const rects = (pts: number[][]) => pts.map(([x, y]) => centred(x!, y!, w, h));
  const inZone = rects(inside);
  const rings = Array.from({ length: TAG_RINGS }, (_, k) => rects(around(k)));
  const out = rings.flat();
  const found = inZone.find((r) => free(r) && offSymbols(r))
    ?? rings[0]!.find((r) => free(r) && offSymbols(r) && onFloor(r) && symbols.every((s) => !rectsOverlap(s.zone, r)))
    ?? out.find((r) => free(r) && offSymbols(r) && onFloor(r))
    ?? [...inZone, ...out].find(free);
  if (found) return found;
  // aucune place libre (jamais vu) : celle qui recouvre le moins les numéros et les autres étiquettes
  const cover = (r: Rect) => [...numbers, ...tags].reduce((n, x) => n + overlapArea(grow(x, TAG_GAP), r), 0);
  return [...inZone, ...out].reduce((best, r) => (cover(r) < cover(best) ? r : best));
}

/** Emprise dessinée d'un symbole : son rectangle, plus l'abattant d'une trappe ouverte (échelle en haut, côté nord). */
function symbolBounds(g: StairSymbol): Rect {
  const d = g.draw;
  return g.kind === 'ladder' && d.end !== 'bottom' ? { x: d.x, y: d.y - 0.75, w: d.w, h: d.h + 0.75 } : d;
}

/** Effets des escaliers sur le décor : zones et abords laissés libres, numéros déplacés, salles des escaliers descendants. */
function stairDecor(level: Level, stairs: readonly StairEnd[], zones: readonly Rect[], roomLabels: ReadonlyMap<number, Rect>): StairDecor {
  const keepFree = new Set<string>();
  const zoneCells = new Set<string>();
  for (const z of zones) {
    for (const c of rectCells(z)) zoneCells.add(pointKey(c));
    for (const c of rectCells(grow(z, 1))) keepFree.add(pointKey(c));
  }
  for (const [, r] of roomLabels) for (const c of touched(grow(r, LABEL_MARGIN))) keepFree.add(pointKey(c));
  return { keepFree, zones: zoneCells, downRooms: downStairRooms(level, stairs) };
}

const visible = (r: Rect, filter?: ReadonlySet<string>) => !filter || rectCells(r).every((c) => filter.has(pointKey(c)));

/**
 * Symboles des escaliers, après les objets du décor et avant les murs : `<g class="stairway" data-kind data-end>`
 * par zone. Décalage à main levée des styles encrés sur `fork('render').fork('stairs').fork('<x,y>')` (coin de la
 * zone). Page de salle : seulement les zones entièrement dans ses cases.
 */
export function stairsSvg(layout: StairLayout, palette: StylePalette, style: RenderStyle, seed: string, filter?: ReadonlySet<string>): string {
  const inked = style.wall.jitter > 0;
  const root = new Rng(seed).fork('render').fork('stairs');
  const body = layout.symbols.filter((g) => visible(g.zone, filter)).map((g) => {
    const rng = inked ? root.fork(`${g.zone.x},${g.zone.y}`) : null;
    const z = g.zone;
    return `<g class="stairway" data-kind="${g.kind}" data-end="${g.draw.end}" data-rect="${z.x} ${z.y} ${z.w} ${z.h}">`
      + stairSymbolSvg(g.kind, g.draw, palette.ink, palette.paper, style.decorStroke, rng) + '</g>';
  }).join('');
  return body ? `<g class="stairways">${body}</g>` : '';
}

/** Texte d'une étiquette : lettre et flèche (« A▼ » en haut, « A▲ » en bas). */
export const stairTag = (end: StairEnd) => `${end.label}${end.end === 'top' ? '▼' : '▲'}`;

/**
 * Étiquettes « A▼ » / « A▲ » (spec §8), après les numéros de salle : cartouche à l'encre, lettre et triangle au
 * papier (le triangle est un tracé, pour ne pas dépendre de la police).
 */
export function stairLabelsSvg(layout: StairLayout, palette: StylePalette, filter?: ReadonlySet<string>): string {
  const body = layout.labels.filter((l) => visible(l.zone, filter)).map(({ end, rect: r }) => {
    const tx = r.x + TAG_PAD / 2 + (TAG_CHAR * end.label.length) / 2;
    const ux = r.x + r.w - TAG_PAD / 2 - TAG_TRI / 2, uy = r.y + r.h / 2, a = 0.17;
    const tri = end.end === 'top'
      ? `M${f(ux - a)} ${f(uy - a * 0.8)}H${f(ux + a)}L${f(ux)} ${f(uy + a * 0.9)}Z`
      : `M${f(ux - a)} ${f(uy + a * 0.8)}H${f(ux + a)}L${f(ux)} ${f(uy - a * 0.9)}Z`;
    return `<g class="stair-label" data-label="${stairTag(end)}"><rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="0.12" fill="${palette.ink}"/>`
      + `<text x="${f(tx)}" y="${f(uy + 0.03)}">${end.label}</text><path d="${tri}"/></g>`;
  }).join('');
  if (!body) return '';
  return `<g font-family="'${LABEL_FONT_FAMILY}', 'Arial Black', Arial, sans-serif" font-weight="800" font-size="0.56" fill="${palette.paper}" text-anchor="middle" dominant-baseline="central">${body}</g>`;
}

/**
 * Zones de clic des escaliers (aperçu seulement) : par extrémité, son étiquette et ses zones (sauf une zone partagée
 * avec une autre extrémité, où seule l'étiquette distingue les deux), `data-stair`, `data-target-floor` et
 * l'info-bulle « vers <niveau> ».
 */
export function stairZonesSvg(layout: StairLayout): string {
  const shared = new Set(layout.symbols.filter((g) => g.ends.length > 1).map((g) => pointKey(g.zone)));
  const seen = new Set<StairEnd>();
  const out = layout.labels.map((l) => l.end).filter((e) => !seen.has(e) && seen.add(e)).map((end) => {
    const rects = [
      ...end.at.filter((z) => !shared.has(pointKey(z))),
      ...layout.labels.filter((l) => l.end === end).map((l) => l.rect),
    ].map((r) => `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}"/>`).join('');
    return `<g class="stair-zone" data-stair="${end.label}" data-target-floor="${end.target}"><title>${t('tooltip.stairTo', { name: levelName(end.target) })}</title>${rects}</g>`;
  });
  return out.length ? `<g class="stair-zones" fill="transparent">${out.join('')}</g>` : '';
}
