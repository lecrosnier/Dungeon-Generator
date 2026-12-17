import type { Point, Rect, Side } from '../../core/geometry';
import type { GenerationParams } from '../../core/model';
import type { Rng } from '../../core/rng';
import { shapeCells } from '../../core/shapes';
import { FloorMap } from '../floormap';
import type { Draft, DraftConnection, DraftDoor, DraftRoom } from '../layout';
import { axisShape, drawAxisShapes, hallFits, middleFits, shapeFits, steerBands, type AxisShapes } from './axis';
import { cutHalf, cutOnce, ImposedError, MIN_SIDE, type Region, type Work } from './cut';
import { doorGraph, isSmall, placeDoors, reach, type Part } from './doors';
import { bandRects, MIN_COURT, MIN_HW, pickFootprint, resolveFootprint, sidePieces, type Band } from './footprint';
import { entranceSide, orientDraft } from './orient';

/** Tentatives de construction : l'aire visée est agrandie de 25 % à chaque nouvelle tentative. */
const ATTEMPTS = 4;
const GROWTH_FACTOR = 1.25;
/** Galerie d'axe de 3 cases (demi-largeur 1) : probabilité, si toutes les bandes du corps sont assez larges. */
const WIDE_GALLERY_PROBABILITY = 0.4;
/** Demi-largeur de la grande salle, en part de la demi-largeur de la bande du fond. */
const HALL_SHARE = [0.3, 0.55] as const;
/** En deçà, la grande salle occupe toute la bande du fond. */
const HALL_FULL_BELOW = 6;
/** Vides tirés (spec §5.4) : au plus 3 (une paire symétrique compte pour un), un par 3 pièces latérales visées. */
const MAX_VOIDS = 3;
const PIECES_PER_VOID = 3;
const VOID_KINDS = ['secret', 'stairwell', 'solid', 'empty'] as const;
/** Donjon à plusieurs niveaux : aucune cage d'escalier ne mène nulle part (spec multi-niveaux §6.1). */
const VOID_KINDS_MULTI = ['secret', 'solid', 'empty'] as const;
/** Découpes essayées (flux distincts) avant de relâcher les règles de portes. */
const CUT_TRIES = 6;
/** Dernières découpes : rotondes et octogones de l'axe redeviennent rectangulaires (plus d'emplacements de porte). */
const PLAIN_TRIES = 2;

/** Emprise imposée (spec §5.1), dans le repère canonique de `bandRects` ; argument de fonction seulement. */
export interface ImposedFootprint {
  bands: Band[];
  /**
   * Cages d'escalier imposées (contenues dans une aile) : salles `stairs` (spec §6 bis), leur reflet aussi ; les
   * restes trop minces autour d'elles sont des massifs.
   */
  stairwells?: Rect[];
  /**
   * Faux : seules les cages données sont des cages, le reflet d'une cage seule est une pièce ordinaire (escaliers
   * entre niveaux, spec multi-niveaux §6.1 ; l'escalier d'honneur donne ses deux zones). Vrai par défaut.
   */
  mirrorStairwell?: boolean;
  /**
   * Cage d'arrivée (l'une des `stairwells`) d'un niveau hors du rez-de-chaussée : salle d'entrée du niveau. Si elle
   * borde la galerie d'axe, la largeur de la galerie est choisie pour la toucher et la cage y est ouverte en premier
   * (si une porte y passe) ; sinon elle est ouverte depuis une pièce voisine, comme toute cage.
   */
  arrival?: Rect;
  /** Faux : pas de porte extérieure (niveau hors du rez-de-chaussée). Vrai par défaut. */
  outsideDoor?: boolean;
  /** Donjon à plusieurs niveaux : les vides tirés ne sont jamais des cages d'escalier. */
  multi?: boolean;
  /** Bord d'entrée imposé ; sinon tiré d'après `params.entrance`. */
  side?: Side;
}

/** Options de construction d'un plan, hors emprise. */
type BuildOptions = Omit<ImposedFootprint, 'bands' | 'stairwells' | 'side'>;

/**
 * Bâtiment symétrique (spec §5.1–5.3) : quelques tentatives, emprise agrandie si les pièces manquent, la
 * meilleure (le plus de salles, galeries exclues) est gardée. Flux `building` du générateur racine seulement.
 */
export function growBuildingAttempts(params: GenerationParams, root: Rng): Draft {
  const building = root.fork('building');
  const kind = resolveFootprint(building.fork('footprint'), params.footprint);
  const side = entranceSide(building.fork('orientation'), params.entrance);
  let best: { draft: Draft; n: number } | null = null;
  for (let k = 0; k < ATTEMPTS; k++) {
    const rng = building.fork(k === 0 ? 'attempt' : `attempt#${k + 1}`);
    const { bands, shapes } = axisPlan(rng, params, pickFootprint(rng.fork('footprint'), kind, params.roomCount, GROWTH_FACTOR ** k));
    const draft = buildOn(rng, params, bands, [], shapes);
    const n = countRooms(draft);
    if (!best || n > best.n) best = { draft, n };
    if (n >= params.roomCount) break;
  }
  if (!best) throw new Error('unreachable');
  return orientDraft(best.draft, side);
}

/**
 * Mode Variées : formes de l'axe tirées (flux `shapes`), bandes retaillées pour les tenir (`maxSteer` cases au
 * plus ; 0 pour une emprise imposée). Mode Rectangulaires : rien.
 */
function axisPlan(rng: Rng, params: GenerationParams, bands: Band[], maxSteer?: number): { bands: Band[]; shapes: AxisShapes } {
  if (params.roomShapes !== 'varied') return { bands, shapes: {} };
  return steerBands(bands, drawAxisShapes(rng.fork('shapes'), bands), maxSteer);
}

/** Salles comptées dans `roomCount` : galeries, cour d'un U et cages d'escalier exclues. */
export function countRooms(draft: Draft): number {
  return draft.rooms.filter((r) => !r.gallery && !r.court && !r.stairs).length;
}

/**
 * Plan intermédiaire d'un bâtiment : galerie d'axe ou cour d'un U (clé 0, entrée), grande salle du fond (`big`), pièces latérales
 * et galeries transversales en miroir, murs d'une case. Construit dans le repère canonique (axe nord-sud, entrée au
 * sud ; emprise imposée exprimée dans ce repère), puis tourné vers le bord d'entrée (spec §5.5).
 */
export function growBuilding(rng: Rng, params: GenerationParams, imposed?: ImposedFootprint): Draft {
  const stairwells = imposed?.stairwells ?? [];
  const picked = axisPlan(rng, params, imposed?.bands ?? pickFootprint(rng.fork('footprint'), params.footprint, params.roomCount), imposed ? 0 : undefined);
  // Cage imposée : pas de pièce d'axe au milieu (elle rétrécirait les ailes où la cage est placée).
  if (stairwells.length) delete picked.shapes.middle;
  const draft = buildOn(rng, params, picked.bands, stairwells, picked.shapes, imposed);
  return orientDraft(draft, imposed?.side ?? entranceSide(rng.fork('orientation'), params.entrance));
}

function buildOn(
  rng: Rng, params: GenerationParams, bands: readonly Band[], stairwells: readonly Rect[], shapes: AxisShapes, opts: BuildOptions = {},
): Draft {
  if (bands.length < 2) throw new Error('growBuilding: il faut au moins deux bandes');
  if (bands.some((b) => b.h < MIN_SIDE) || bands.slice(1).some((b) => b.hw < MIN_HW) || bands[0]!.hw < 1) {
    throw new Error('growBuilding: bande trop petite');
  }
  if (bands.slice(0, -1).some((b) => b.court !== undefined)) throw new Error('growBuilding: seule la bande d\'entrée peut avoir une cour');
  const lastBand = bands[bands.length - 1]!;
  if (lastBand.court !== undefined && (lastBand.court < MIN_COURT || lastBand.hw - lastBand.court < MIN_SIDE)) {
    throw new Error('growBuilding: cour ou ailes trop étroites');
  }
  const { axis: X, rects, bounds } = bandRects(bands);
  const target = sidePieces(params.roomCount);
  const body = bands.slice(1);
  const hw0 = bands[0]!.hw;
  const top = rects[0]!;
  const last = rects[rects.length - 1]!;
  // Mode Variées : grande salle carrée (rotonde, octogone) ; pièce d'axe carrée dans la bande sous la grande salle,
  // la galerie d'axe partant alors de la bande suivante. Une forme qui ne tient pas dans sa bande est abandonnée.
  const hallHalf = shapes.hall && shapeFits(shapes.hall, top.h) && hallFits(hw0)((top.h - 1) / 2) ? (top.h - 1) / 2 : undefined;
  const mid = shapes.middle && bands.length >= 3 && shapeFits(shapes.middle, rects[1]!.h) && middleFits(bands[1]!.hw)((rects[1]!.h - 1) / 2)
    ? { half: (rects[1]!.h - 1) / 2, kind: shapes.middle }
    : undefined;
  /** Bandes de la galerie d'axe (indices dans `bands`) ; en U, elle s'arrête au mur nord de la cour. */
  const firstGallery = mid ? 2 : 1;
  const isU = lastBand.court !== undefined;
  const galleryBands = bands.slice(firstGallery, isU ? -1 : undefined);
  /**
   * Cour d'un U (spec §6 ter) : salle d'entrée entre les murs des ailes, du mur nord de la bande au mur d'entrée
   * (où donne la porte d'entrée).
   */
  const courtRect: Rect | undefined = isU ? { x: X - lastBand.court! + 1, y: last.y, w: 2 * lastBand.court! - 1, h: last.h } : undefined;
  const mirror = (r: Rect): Rect => ({ x: 2 * X - (r.x + r.w - 1), y: r.y, w: r.w, h: r.h });
  const rectKey = (r: Rect) => `${r.x},${r.y},${r.w},${r.h}`;
  const right = (r: Rect) => r.x + r.w - 1;

  // Cages imposées : ramenées sur la moitié gauche ; leur reflet est une cage aussi, sauf `mirrorStairwell` faux :
  // le reflet d'une cage donnée seule reste alors une pièce ordinaire (`plain`).
  const holes = new Map<string, Rect>();
  const given = new Set(stairwells.map(rectKey));
  const plain = new Set<string>();
  for (const s of stairwells) {
    if (s.x <= X && right(s) >= X) throw new ImposedError('growBuilding: cage d\'escalier imposée sur l\'axe (non prise en charge)');
    const h = s.x > X ? mirror(s) : s; // une cage et son reflet imposés tous deux : une seule cage à isoler
    holes.set(rectKey(h), h);
  }
  const imposed = new Set([...holes.values()].flatMap((h) => [rectKey(h), rectKey(mirror(h))]));
  if (opts.mirrorStairwell === false) {
    for (const h of holes.values()) for (const r of [h, mirror(h)]) if (!given.has(rectKey(r))) plain.add(rectKey(r));
  }
  // Cage d'arrivée : sa cage isolée sur la moitié gauche, et la demi-largeur de galerie d'axe qui la toucherait.
  if (opts.arrival && !given.has(rectKey(opts.arrival))) throw new Error('growBuilding: cage d\'arrivée hors des cages imposées');
  const arrivalHole = opts.arrival && (opts.arrival.x > X ? mirror(opts.arrival) : opts.arrival);
  const touching = arrivalHole ? X - 2 - right(arrivalHole) : -1;
  const entranceDoor: DraftDoor = { at: { x: X, y: bounds.y + bounds.h - 1 }, orientation: 'h' };
  if (opts.outsideDoor !== false) entranceDoor.outside = true;
  const loops = Math.round(params.loopRate * params.roomCount);
  // Emprise bâtie, cour exclue (au sol extérieur hors du souterrain) : un vide sans explication ne la touche jamais,
  // ni l'extérieur.
  const built = new Set<string>();
  rects.forEach((r, i) => {
    const b = bands[i]!;
    const parts = b.court === undefined ? [r] : [{ ...r, w: b.hw - b.court }, mirror({ ...r, w: b.hw - b.court })];
    for (const p of parts) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) built.add(`${x},${y}`);
  });
  const onPerimeter = (r: Rect): boolean => {
    for (let x = r.x; x < r.x + r.w; x++) if (!built.has(`${x},${r.y - 2}`) || !built.has(`${x},${r.y + r.h + 1}`)) return true;
    for (let y = r.y; y < r.y + r.h; y++) if (!built.has(`${r.x - 2},${y}`) || !built.has(`${r.x + r.w + 1},${y}`)) return true;
    return false;
  };

  /**
   * Une découpe complète (essai `k`) : galerie d'axe, grande salle, coupes, vides tirés, portes. Null si les
   * portes ne passent pas aux règles strictes (sauf au dernier essai, où elles sont relâchées).
   */
  const plan = (k: number): { parts: Part[]; doors: NonNullable<ReturnType<typeof placeDoors>> } | null => {
    const label = (name: string) => (k === 0 ? name : `${name}#${k + 1}`);
    const cut = rng.fork(label('cut'));
    const shaped = k < CUT_TRIES - PLAIN_TRIES;
    // Galerie d'axe : 1 ou 3 cases, continue de la bande sous la grande salle (ou la pièce d'axe) jusqu'au mur
    // d'entrée (en U : jusqu'au mur nord de la cour, s'il y a des bandes entre la grande salle et la cour).
    // Une cage imposée contre la galerie d'axe d'une case l'interdit à 3 cases ; la cage d'arrivée qui la borde la
    // fixe (spec multi-niveaux §6.1 : la galerie d'axe part de l'escalier d'arrivée).
    const wide = galleryBands.every((b) => b.hw >= MIN_HW + 1) && [...holes.values()].every((h) => right(h) <= X - 3);
    const g = touching === 0 || (touching === 1 && wide) ? touching : wide && cut.chance(WIDE_GALLERY_PROBABILITY) ? 1 : 0;
    // Grande salle : carrée si sa forme le demande ; sinon toute la bande du fond si elle est étroite ou si les
    // ailes du corps suffisent déjà.
    const hallHw = hallHalf ?? (hw0 < HALL_FULL_BELOW || body.length >= target
      ? hw0
      : cut.int(Math.max(2, Math.round(hw0 * HALL_SHARE[0])), Math.max(2, Math.min(hw0 - MIN_SIDE - 1, Math.round(hw0 * HALL_SHARE[1])))));

    // Côtés des bandes : contre la galerie d'axe, la pièce d'axe ou le mur des ailes côté cour (ni galerie
    // transversale, qui ne rejoindrait pas la galerie d'axe ; vers la cour, seulement des portes en option).
    const regions: Region[] = [];
    if (hallHw < hw0) regions.push({ rect: { x: top.x, y: top.y, w: hw0 - hallHw - 1, h: top.h }, crossable: false });
    rects.slice(1).forEach((r, i) => {
      const b = body[i]!;
      if (mid && i === 0) regions.push({ rect: { x: r.x, y: r.y, w: b.hw - mid.half - 1, h: r.h }, crossable: false });
      else if (b.court !== undefined) regions.push({ rect: { x: r.x, y: r.y, w: b.hw - b.court, h: r.h }, crossable: false });
      else regions.push({ rect: { x: r.x, y: r.y, w: b.hw - g - 1, h: r.h }, crossable: true });
    });
    for (const h of holes.values()) {
      if (!regions.some((reg) => h.x >= reg.rect.x && h.y >= reg.rect.y && h.x + h.w <= reg.rect.x + reg.rect.w && h.y + h.h <= reg.rect.y + reg.rect.h)) {
        throw new ImposedError('growBuilding: cage d\'escalier imposée hors des ailes');
      }
    }
    const half = cutHalf(cut, regions, target, [...holes.values()]);

    // Plan complet : galerie d'axe (ou cour d'un U, puis sa galerie éventuelle), grande salle, pièce d'axe
    // éventuelle (les `fixed` morceaux de l'axe), puis chaque morceau gauche suivi de son reflet.
    const assemble = (): Part[] => {
      const gy = rects[firstGallery]!.y;
      const hall: Part = { rect: { x: X - hallHw, y: top.y, w: 2 * hallHw + 1, h: top.h }, kind: 'room', big: true, twin: 1 };
      if (shaped && hallHalf !== undefined) hall.shape = shapes.hall!;
      const parts: Part[] = courtRect
        ? [{ rect: courtRect, kind: 'court', twin: 0 }, hall]
        : [{ rect: { x: X - g, y: gy, w: 2 * g + 1, h: last.y + last.h - gy }, kind: 'gallery', twin: 0 }, hall];
      if (courtRect && gy < last.y) parts.push({ rect: { x: X - g, y: gy, w: 2 * g + 1, h: last.y - 1 - gy }, kind: 'gallery', twin: 2 });
      if (mid) {
        const r = rects[1]!;
        const room: Part = { rect: { x: X - mid.half, y: r.y, w: 2 * mid.half + 1, h: r.h }, kind: 'room', twin: 2 };
        if (shaped) room.shape = mid.kind;
        parts.push(room);
      }
      for (const p of half) {
        const i = parts.length;
        const part: Part = { rect: p.rect, kind: p.kind, twin: i + 1 };
        if (p.secret) part.secret = true;
        if (p.stairs) part.stairs = true;
        if (p.fill) part.fill = p.fill;
        parts.push(part, { ...part, rect: mirror(p.rect), twin: i });
      }
      return parts;
    };
    const fixed = mid || (courtRect && rects[firstGallery]!.y < last.y) ? 3 : 2;
    drawVoids(rng.fork(label('voids')), cut, half, assemble, X, entranceDoor.at, target, fixed, onPerimeter, opts.multi === true);
    const parts = assemble();
    const first = arrivalHole ? parts.findIndex((p) => p.stairs && rectKey(p.rect) === rectKey(arrivalHole)) : -1;
    const doors = placeDoors(rng.fork(label('doors')), parts, X, entranceDoor.at, loops, k === CUT_TRIES - 1, first < 0 ? undefined : first);
    return doors && { parts, doors };
  };
  let made: ReturnType<typeof plan> = null;
  for (let k = 0; k < CUT_TRIES && !made; k++) made = plan(k);
  const { parts, doors } = made!;

  // Salles du plan : morceaux atteints (un morceau isolé par une cage imposée devient un vide). Une cage imposée
  // (ou son reflet) inaccessible ferait perdre un escalier : `ImposedError`, la tentative échoue. L'entrée (clé 0)
  // est la galerie d'axe ou la cour, ou la cage d'arrivée (`opts.arrival`), quelle que soit la pièce qui l'ouvre.
  const entry = opts.arrival ? parts.findIndex((p) => p.stairs && rectKey(p.rect) === rectKey(opts.arrival!)) : 0;
  if (entry < 0) throw new Error('growBuilding: cage d\'arrivée introuvable');
  const order = [entry, ...[...parts.keys()].filter((i) => i !== entry)];
  const keyOf = new Map<number, number>();
  const rooms: DraftRoom[] = [];
  for (const i of order) {
    const p = parts[i]!;
    if (p.kind === 'void') continue;
    if (!doors.reached.has(i)) {
      if (p.stairs && imposed.has(rectKey(p.rect))) throw new ImposedError('growBuilding: cage d\'escalier imposée inaccessible');
      continue;
    }
    keyOf.set(i, rooms.length);
    const room: DraftRoom = { key: rooms.length, shape: axisShape(p.shape, p.rect), isEntrance: i === entry };
    if (p.kind === 'gallery') room.gallery = true;
    if (p.kind === 'court') room.court = true;
    if (p.stairs && !plain.has(rectKey(p.rect))) room.stairs = true;
    rooms.push(room);
  }
  const connections: DraftConnection[] = doors.links.map((l) => ({
    a: keyOf.get(l.a)!, b: keyOf.get(l.b)!, kind: 'direct', doors: [l.door], isLoop: l.isLoop,
  }));

  const map = new FloorMap(bounds);
  for (const r of rooms) map.place(shapeCells(r.shape), []);
  map.place([], [...(entranceDoor.outside ? [entranceDoor.at] : []), ...connections.map((c) => c.doors[0]!.at)]);

  // Vides : massifs dessinés (tirés, ou restes trop minces autour d'une cage imposée) ; vides sans explication
  // (`void`) rendus en roche pleine.
  const features: NonNullable<Draft['features']> = [];
  const empty: Rect[] = [];
  for (const p of parts) {
    if (p.kind !== 'void') continue;
    if (p.fill === 'empty') empty.push(p.rect);
    features.push({ kind: p.fill === 'solid' ? 'solid' : 'void', rect: p.rect });
  }
  // Emprise bâtie : les bandes (la cour d'un U est une salle, fermée par le mur d'entrée).
  const footprint: Rect[] = [...rects];
  const draft: Draft = {
    bounds, map, rooms, connections, entranceDoor,
    bigRooms: parts.flatMap((p, i) => (p.big && keyOf.has(i) ? [keyOf.get(i)!] : [])),
    building: {
      axis: X,
      side: 's',
      bands: bands.map((b) => ({ ...b })),
      footprint,
      voids: parts.filter((p, i) => p.kind === 'void' || !doors.reached.has(i)).map((p) => p.rect),
      empty,
    },
  };
  if (doors.relaxed) draft.building!.relaxed = true;
  if (features.length) draft.features = features;
  return draft;
}

/**
 * Vides tirés (spec §5.4, §6 bis) : de 0 à 3 selon la taille, chacun d'une nature tirée, pris parmi les petites
 * pièces latérales gauches non traversantes (leur retrait ne coupe aucune autre salle de l'entrée) ; le reflet
 * suit. La pièce secrète et la cage d'escalier restent des salles à porte unique (feuilles) ; la cage est prise
 * contre une galerie si possible. Un vide sans explication ne touche jamais le pourtour (`onPerimeter` : mur
 * extérieur ou cour). Une cage ou un vide sans sol retire une salle du compte : une coupe de plus la rend (la pièce
 * secrète, elle, compte comme salle). `fixed` : nombre de morceaux de l'axe en tête du plan complet (le morceau
 * gauche `i` de `half` y est en `fixed + 2i`). `multi` : donjon à plusieurs niveaux, jamais de cage tirée.
 */
function drawVoids(
  rng: Rng, cut: Rng, half: Work[], assemble: () => Part[], X: number, entrance: Point, target: number, fixed: number,
  onPerimeter: (r: Rect) => boolean, multi: boolean,
): void {
  const n = rng.int(0, Math.min(MAX_VOIDS, Math.round(target / PIECES_PER_VOID)));
  const kinds = Array.from({ length: n }, () => rng.pick(multi ? VOID_KINDS_MULTI : VOID_KINDS));
  for (const kind of kinds) {
    const parts = assemble();
    const g = doorGraph(parts, X, entrance);
    const blocked = new Set<number>();
    const leaves = new Set<number>();
    parts.forEach((p, i) => {
      if (p.kind === 'void') blocked.add(i);
      if (p.secret || p.stairs) leaves.add(i);
    });
    const leaf = kind === 'secret' || kind === 'stairwell';
    const all = reach(g, blocked, leaves);
    let pool = parts.flatMap((p, i) => {
      if (p.rect.x > X || !isSmall(p) || p.secret || p.stairs || !all.has(i)) return [];
      if (kind === 'empty' && onPerimeter(p.rect)) return [];
      const b = new Set(blocked), l = new Set(leaves);
      (leaf ? l : b).add(i);
      const r = reach(g, b, l);
      return [...all].every((j) => j === i ? !leaf || r.has(j) : r.has(j)) ? [i] : [];
    });
    if (kind === 'stairwell') {
      const nearGallery = pool.filter((i) => [...(g.adj.get(i) ?? [])].some((j) => parts[j]!.kind === 'gallery'));
      if (nearGallery.length) pool = nearGallery;
    }
    if (pool.length === 0) continue;
    const piece = half[(rng.pick(pool) - fixed) / 2]!;
    if (kind === 'secret') {
      piece.secret = true;
    } else {
      if (kind === 'stairwell') piece.stairs = true;
      else {
        piece.kind = 'void';
        piece.fill = kind;
      }
      cutOnce(cut, half);
    }
  }
}
