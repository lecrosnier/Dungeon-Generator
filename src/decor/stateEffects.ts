import { pointKey, type Rect, type Point, type Side } from '../core/geometry';
import type { Level, Room } from '../core/model';
import { Rng } from '../core/rng';
import { shapeCells } from '../core/shapes';
import { pillarCenters, pillarFootprint } from '../render/parts/pillars';
import { f } from '../render/fmt';
import type { FloodLevels } from './flood';
import type { StateId } from './ids';
import { labelCells } from './label';
import { floorOwners, openingsOf } from './openings';
import { DECOR_DENSITY, PROP_FOOTPRINT, placeItem, RoomPlacer, stateRecipe, type PlacedProp } from './place';
import { broken, RUIN_RATE, ruinOne, ruinProps, toppled } from './states';
import { PROP_TAG } from './tags';
import type { PropId, Theme } from './types';
import { webZones } from './webs';

/** Part des objets « stock », « mobilier » et « éclairage » gardés (spec lieux et états §7). */
export const KEEP_RATE: Readonly<Record<StateId, number>> = { active: 1, ruined: 0.6, webs: 0.7, flooded: 0.7, occupied: 1, blockade: 1 };
/**
 * Part du mobilier touché, hors À l'abandon (`RUIN_RATE`, sur le flux de la ruine) : renversé en araignées,
 * cassé (sinon renversé) en Occupé.
 */
export const TOPPLE_RATE: Readonly<Partial<Record<StateId, number>>> = { webs: 0.45, occupied: 0.5 };

/** Plan et décor dont le repli des petites salles a besoin ; `theme` nul : plan sans thème, pas de repli. */
export interface StateEnv {
  level: Level;
  theme: Theme | null;
  functions: ReadonlyMap<number, string>;
  pillarRooms: readonly number[];
  water: ReadonlySet<string>;
  partial: ReadonlySet<string>;
  /** Paliers de l'état Inondé (`floodLevels`) : objets immergés et débris flottants ; absent hors de cet état. */
  flood?: FloodLevels;
  /** Cases interdites aux objets, praticables (zones d'escalier et leurs abords, voir `RoomPlacer`). */
  keepFree?: ReadonlySet<string>;
  cocoons?: ReadonlySet<string>;
}

/** L'état retire-t-il toujours cet objet ? (Occupé : les stocks sont pillés.) */
const alwaysRemoved = (prop: string, state: StateId): boolean => state === 'occupied' && PROP_TAG[prop] === 'stock';

/**
 * Variante d'un objet gardé : stock plein (`-full`) en activité, reste (`-remnant`) à l'abandon et en araignées,
 * stock normal en inondé (immergé), quand la variante existe ; éclairage allumé en activité et en Occupé, éteint ailleurs.
 */
function variant(p: PlacedProp, state: StateId): PlacedProp {
  const tag = PROP_TAG[p.prop];
  if (tag === 'light') return { ...p, lit: state === 'active' || state === 'occupied' || state === 'blockade' };
  if (tag !== 'stock') return p;
  if (state === 'flooded') return p;
  const suffix = state === 'active' ? 'full' : state === 'occupied' ? null : 'remnant';
  const v = suffix ? `${p.prop}-${suffix}` : null;
  return v && PROP_FOOTPRINT[v] ? { ...p, prop: v } : p;
}

/** Hors À l'abandon : mobilier renversé (araignées) ou cassé, sinon renversé (Occupé), à `TOPPLE_RATE`. */
function topple(p: PlacedProp, state: StateId, rng: Rng): PlacedProp {
  const rate = TOPPLE_RATE[state];
  if (rate === undefined || PROP_TAG[p.prop] !== 'furniture' || !rng.chance(rate)) return p;
  return state === 'occupied' ? broken(p, rng) : toppled(p, rng);
}

/** Sous-flux par salle, créé à la demande. */
function perRoom(root: Rng): (roomId: number) => Rng {
  const rngs = new Map<number, Rng>();
  return (id) => rngs.get(id) ?? rngs.set(id, root.fork(`room-${id}`)).get(id)!;
}

const cellKeys = (p: PlacedProp): string[] => {
  const out: string[] = [];
  for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) out.push(`${x},${y}`);
  return out;
};

/**
 * Effets d'un état sur les objets posés par `placeDecor(…, state)` (spec lieux et états §11 point 7) :
 * 2. tri des objets gardés : seuls les « stock », « mobilier » et « éclairage » sont retirés, à `KEEP_RATE` ;
 *    en Occupé, tous les stocks sont retirés (pillés) ;
 * 3. sur les objets restants, mobilier renversé ou cassé (À l'abandon : `ruinProps`, flux de la ruine ; araignées
 *    et Occupé : `TOPPLE_RATE`), puis variantes des stocks et éclairage allumé ou éteint ;
 * 4. ajouts de l'état : `additions` (gravats…), qui reçoit les objets et rend la liste complétée ; en Occupé,
 *    camps (`campfire` entouré de `fur-bedroll`), butin (`loot`, à la place des stocks pillés) et os ; en
 *    araignées (avec un thème), os dans les salles envahies (`occupiedAdditions`, `webBones`) ; en activité (avec
 *    un thème), un brasero allumé par salle qui a la place (`activeBraziers`) ; en inondé (avec un thème), débris
 *    flottants dans les salles noyées (`floodDebris`) ;
 * 5. repli des petites salles : une salle que les effets ont vidée (elle avait des objets après la pose, elle
 *    n'en a plus hors gravats) reçoit, s'il a la place, un objet de la recette de l'état, sinon de la recette
 *    d'origine (sans les stocks en Occupé), qui subit les effets 3 ; il évite les objets déjà posés ;
 * 6. densité : les étapes 2 et 3 ne font que retirer ou remplacer des objets à la même empreinte, et le repli ne
 *    pose qu'un objet dans une salle vide, comme celui de `placeDecor` : la limite `DECOR_DENSITY` de la pose
 *    est donc tenue sans autre retrait ;
 * puis, en inondé, les objets des salles au palier 2 sont à demi immergés (`submerged: 'half'`), ceux du palier 3
 * sous l'eau (`'full'`), hors débris flottants.
 * Tirages sur `new Rng(seed).fork('decor').fork('state').fork('<effet>').fork('room-<id>')` (`keep`, `topple`,
 * `camps`, `loot`, `bones`, `braziers`, `debris`, `fallback`) ; la ruine garde son flux. Les ajouts tiennent
 * la densité : ils ne dépassent pas `DECOR_DENSITY` des cases libres, objets déjà posés comptés (le butin posé
 * sur la case d'un stock pillé la remplace et ne compte pas).
 */
export function applyStateEffects(
  props: readonly PlacedProp[],
  state: StateId,
  seed: string,
  env: StateEnv,
  additions?: (props: PlacedProp[]) => PlacedProp[],
): PlacedProp[] {
  const root = new Rng(seed).fork('decor').fork('state');
  // 2. tri
  const rate = KEEP_RATE[state];
  const keepRng = perRoom(root.fork('keep'));
  const looted: PlacedProp[] = [];
  let out = props.filter((p) => {
    const tag = PROP_TAG[p.prop];
    // autres objets, et objets déjà renversés par la pose (travées d'une bibliothèque à l'abandon) : gardés
    if (tag === 'other' || p.tilt !== undefined) return true;
    if (alwaysRemoved(p.prop, state)) { looted.push(p); return false; }
    return rate >= 1 || keepRng(p.roomId).chance(rate);
  });
  // 3. renversés et cassés, variantes
  if (state === 'ruined') out = ruinProps(out, seed);
  else {
    const toppleRng = perRoom(root.fork('topple'));
    out = out.map((p) => topple(p, state, toppleRng(p.roomId)));
  }
  out = out.map((p) => variant(p, state));
  // 4. ajouts : gravats (`additions`), puis camps, butin et os
  if (additions) out = additions(out);
  if (state === 'occupied') out = occupiedAdditions(out, looted, root, env);
  if (state === 'webs' && env.theme) out = webBones(out, root, env, seed);
  if ((state === 'active' || state === 'blockade') && env.theme) out = activeBraziers(out, root, env);
  if (state === 'flooded' && env.theme && env.flood) out = floodDebris(out, root, env, env.flood);
  // 5. repli des petites salles
  out = refill(props, out, state, root.fork('fallback'), env);
  if (state !== 'flooded' || !env.flood) return out;
  const tiers = env.flood.rooms;
  return out.map((p) => {
    const t = p.prop === 'flotsam' ? 0 : tiers.get(p.roomId) ?? 0;
    return t === 2 ? { ...p, submerged: 'half' } : t === 3 ? { ...p, submerged: 'full' } : p;
  });
}

function refill(placed: readonly PlacedProp[], props: PlacedProp[], state: StateId, root: Rng, env: StateEnv): PlacedProp[] {
  const { level, theme } = env;
  if (!theme) return props;
  const had = new Set(placed.map((p) => p.roomId));
  // les gravats et les débris flottants ne meublent pas une salle
  const has = new Set(props.filter((p) => p.prop !== 'rubble' && p.prop !== 'flotsam').map((p) => p.roomId));
  const emptied = level.rooms.filter((r) => had.has(r.id) && !has.has(r.id));
  if (emptied.length === 0) return props;
  const occupied = new Set(props.flatMap(cellKeys));
  const owners = floorOwners(level);
  const out = [...props];
  for (const room of emptied) {
    const fn = theme.functions.find((f) => f.id === env.functions.get(room.id));
    if (!fn) continue;
    const rng = root.fork(`room-${room.id}`);
    const placer = new RoomPlacer(level, room, rng, env.partial, owners, env.pillarRooms.includes(room.id), env.water, occupied, env.keepFree, {
      existing: out, cocoons: env.cocoons, dryAccess: fn.water === 'dock' || fn.water === 'bath',
    });
    // éléments de la recette de l'état, puis ceux de la recette d'origine (règle d'avant l'état : une table repoussée
    // contre les murs qui n'y tient pas se pose au centre)
    for (const item of [...stateRecipe(fn.recipe, state), ...fn.recipe]) {
      if (placer.out.length > 0) break;
      if (alwaysRemoved(item.prop, state)) continue;
      placer.countsCover = item.count !== 'fill';
      placeItem(placer, item, 1, () => true);
    }
    for (const p of placer.out) {
      const q = variant(topple(p, state, rng), state);
      // À l'abandon, le mobilier du repli est renversé ou cassé comme les autres, sur le sous-flux du repli
      out.push(state === 'ruined' && PROP_TAG[p.prop] === 'furniture' && rng.chance(RUIN_RATE) ? ruinOne(q, rng) : q);
      for (const k of cellKeys(p)) occupied.add(k);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Ajouts d'état (spec lieux et états §7)

/** Une salle de camp pour environ `ROOMS_PER_CAMP` salles, cherchée parmi les `CAMP_POOL` plus grandes de plus. */
const ROOMS_PER_CAMP = 8;
const CAMP_POOL = 3;
/** Couchages en fourrure autour d'un feu. */
const CAMP_BEDS: readonly [number, number] = [2, 3];
/** Part des stocks pillés remplacés par un tas de butin (au moins un par salle pillée). */
const LOOT_RATE = 0.6;
/** Occupé : chance d'un os par salle ; araignées : os par salle envahie, et dans le repaire. */
const OCCUPIED_BONES = 0.5;
const WEB_BONES: readonly [number, number] = [1, 2];
const LAIR_BONES: readonly [number, number] = [2, 3];

const SIDES: readonly Side[] = ['n', 'e', 's', 'w'];
const SIDE_VEC: Readonly<Record<Side, readonly [number, number]>> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };

/** Salles qui reçoivent des ajouts : ni cage d'escalier, ni cour d'un U. */
const hall = (r: Room): boolean => !r.stairs && !r.court;

/**
 * Pose des ajouts dans les salles, autour des objets déjà posés : un `RoomPlacer` par salle (cases interdites et
 * allée de circulation du décor), cases prises et couverture par salle tenues à jour.
 */
class Adder {
  readonly props: PlacedProp[];
  private readonly taken = new Set<string>();
  private readonly cover = new Map<number, number>();
  private readonly owners: Map<string, number>;

  constructor(props: readonly PlacedProp[], private readonly env: StateEnv) {
    this.props = [...props];
    this.owners = floorOwners(env.level);
    for (const p of props) this.note(p);
  }

  private note(p: PlacedProp): void {
    for (const k of cellKeys(p)) this.taken.add(k);
    if (p.prop !== 'rubble') this.cover.set(p.roomId, (this.cover.get(p.roomId) ?? 0) + p.w * p.h);
  }

  placer(room: Room, rng: Rng): RoomPlacer {
    const { level, partial, pillarRooms, water, keepFree, cocoons, theme, functions } = this.env;
    const waterLayout = theme?.functions.find(fn => fn.id === functions.get(room.id))?.water;
    const dryAccess = waterLayout === 'dock' || waterLayout === 'bath';
    return new RoomPlacer(level, room, rng, partial, this.owners, pillarRooms.includes(room.id), water, this.taken, keepFree, { existing: this.props, cocoons, dryAccess });
  }

  /** Cases que les ajouts peuvent encore couvrir dans la salle de `placer` sans dépasser la densité. */
  room(placer: RoomPlacer, roomId: number): number {
    return Math.floor(DECOR_DENSITY * placer.freeCount) - (this.cover.get(roomId) ?? 0);
  }

  commit(ps: readonly PlacedProp[], extra: Partial<PlacedProp> = {}): void {
    for (const p of ps) {
      const q = { ...p, ...extra };
      this.props.push(q);
      this.note(q);
    }
  }

  /** Pose jusqu'à `n` objets `prop` (1 case) par `candidates`, dans la limite de la densité ; renvoie le nombre posé. */
  scatter(room: Room, rng: Rng, prop: PropId, n: number, rule: 'scatter' | 'wall', extra: Partial<PlacedProp> = {}): number {
    const placer = this.placer(room, rng);
    const budget = this.room(placer, room.id);
    const list = rule === 'wall' ? placer.wallCandidates(prop) : placer.scatterCandidates(prop);
    let k = 0;
    for (const c of list) {
      if (k >= n || (k + 1) * c.w * c.h > budget) break;
      if (placer.tryPlace(prop, c)) k++;
    }
    this.commit(placer.out, extra);
    return k;
  }
}

/** Emplacements d'un couchage autour d'un feu en `(fx, fy)`, du côté `side`, la tête à l'opposé du feu. */
function bedSpots(fx: number, fy: number, side: Side): { x: number; y: number; w: number; h: number; rot: 0 | 90 | 180 | 270 }[] {
  const out: { x: number; y: number; w: number; h: number; rot: 0 | 90 | 180 | 270 }[] = [];
  for (const [gap, off] of [[0, 0], [0, -1], [0, 1], [1, 0]] as const) {
    switch (side) {
      case 'n': out.push({ x: fx + off, y: fy - 2 - gap, w: 1, h: 2, rot: 0 }); break;
      case 's': out.push({ x: fx + off, y: fy + 1 + gap, w: 1, h: 2, rot: 180 }); break;
      case 'w': out.push({ x: fx - 2 - gap, y: fy + off, w: 2, h: 1, rot: 270 }); break;
      case 'e': out.push({ x: fx + 1 + gap, y: fy + off, w: 2, h: 1, rot: 90 }); break;
    }
  }
  return out;
}

/** Camp d'une salle : feu au plus près du centre, 2 ou 3 couchages autour ; rien s'il n'y a pas la place. */
function camp(adder: Adder, room: Room, rng: Rng): boolean {
  const placer = adder.placer(room, rng);
  const budget = adder.room(placer, room.id);
  const want = rng.int(CAMP_BEDS[0], CAMP_BEDS[1]);
  const sides = rng.shuffle(SIDES);
  if (budget < 3) return false;
  for (const fire of placer.centerCandidates('campfire')) {
    if (!placer.tryPlace('campfire', fire)) continue;
    let beds = 0;
    for (const side of sides) {
      if (beds >= want || 1 + 2 * (beds + 1) > budget) break;
      if (bedSpots(fire.x, fire.y, side).some(c => placer.tryPlace('fur-bedroll', c))) beds++;
    }
    if (beds > 0) {
      adder.commit(placer.out.map(p => p.prop === 'campfire' ? { ...p, lit: true } : p));
      return true;
    }
    placer.undo(1);
  }
  return false;
}

/**
 * Occupé par des monstres (spec lieux et états §7) : butin à la place des stocks pillés (`LOOT_RATE`, au moins
 * un par salle pillée), camps dans les plus grandes salles (environ une sur `ROOMS_PER_CAMP`) avec un tas de
 * butin, puis un os dans une salle sur deux.
 */
function occupiedAdditions(props: PlacedProp[], looted: readonly PlacedProp[], root: Rng, env: StateEnv): PlacedProp[] {
  const { level } = env;
  const adder = new Adder(props, env);
  // butin à la place des stocks pillés, sur la case de l'un d'eux (il le remplace : pas de limite de densité)
  const loot = root.fork('loot');
  for (const room of level.rooms) {
    const gone = looted.filter((p) => p.roomId === room.id);
    if (gone.length === 0) continue;
    const rng = loot.fork(`room-${room.id}`);
    const placer = adder.placer(room, rng);
    let placed = 0;
    gone.forEach((p, i) => {
      if (!rng.chance(LOOT_RATE) && !(placed === 0 && i === gone.length - 1)) return;
      const rot = rng.pick([0, 90, 180, 270] as const);
      const cells = cellKeys(p).map((k) => k.split(',').map(Number) as [number, number]);
      if (cells.some(([x, y]) => placer.tryPlace('loot', { x, y, w: 1, h: 1, rot }))) placed++;
    });
    adder.commit(placer.out);
    if (placed === 0) adder.scatter(room, rng, 'loot', 1, 'wall');
  }
  // camps, et un tas de butin dans chaque salle de camp
  const want = Math.max(1, Math.round(level.rooms.length / ROOMS_PER_CAMP));
  const size = (r: Room) => shapeCells(r.shape).length;
  const pool = level.rooms.filter(hall).sort((a, b) => size(b) - size(a) || a.id - b.id).slice(0, want + CAMP_POOL);
  const camps = root.fork('camps');
  let made = 0;
  for (const room of pool) {
    if (made >= want) break;
    const rng = camps.fork(`room-${room.id}`);
    if (!camp(adder, room, rng)) continue;
    made++;
    adder.scatter(room, rng, 'loot', 1, 'wall');
  }
  // os
  const bones = root.fork('bones');
  for (const room of level.rooms.filter(hall)) {
    const rng = bones.fork(`room-${room.id}`);
    if (rng.chance(OCCUPIED_BONES)) adder.scatter(room, rng, 'bones', 1, 'scatter');
  }
  return adder.props;
}

/** Araignées (spec lieux et états §7) : os dans les salles envahies, un peu plus dans le repaire. */
function webBones(props: PlacedProp[], root: Rng, env: StateEnv, seed: string): PlacedProp[] {
  const zones = webZones(env.level, seed);
  const adder = new Adder(props, env);
  const bones = root.fork('bones');
  for (const room of env.level.rooms) {
    const lair = room.id === zones.lair;
    if (!lair && !zones.rooms.includes(room.id)) continue;
    const rng = bones.fork(`room-${room.id}`);
    const [lo, hi] = lair ? LAIR_BONES : WEB_BONES;
    adder.scatter(room, rng, 'bones', rng.int(lo, hi), 'scatter');
  }
  return adder.props;
}

/**
 * En activité et Sous blocus : un brasero mural dans les fonctions prévues à cet effet, si la salle dispose
 * d'une place et n'a encore ni brasero ni foyer.
 */
function activeBraziers(props: PlacedProp[], root: Rng, env: StateEnv): PlacedProp[] {
  const adder = new Adder(props, env);
  const braziers = root.fork('braziers');
  const eligible = new Set(env.theme?.functions.filter(fn => fn.brazier).map(fn => fn.id));
  const hasBrazier = new Set(props.filter(p => p.prop === 'brazier' || p.prop === 'firepit').map(p => p.roomId));
  for (const room of env.level.rooms) {
    if (!hall(room) || room.gallery || hasBrazier.has(room.id) || !eligible.has(env.functions.get(room.id) ?? '')) continue;
    adder.scatter(room, braziers.fork(`room-${room.id}`), 'brazier', 1, 'wall', { lit: true });
  }
  return adder.props;
}

/** Débris flottants par salle noyée : un, et deux dans les salles de plus de `DEBRIS_BIG_ROOM` cases. */
const DEBRIS_BIG_ROOM = 20;

/**
 * Inondé (spec lieux et états §7) : quelques débris flottants (`flotsam`) dans les salles au palier 3, hors des
 * ouvertures et de leurs abords, dans la limite de densité.
 */
function floodDebris(props: PlacedProp[], root: Rng, env: StateEnv, flood: FloodLevels): PlacedProp[] {
  const adder = new Adder(props, env);
  const debris = root.fork('debris');
  for (const room of env.level.rooms) {
    if (!hall(room) || flood.rooms.get(room.id) !== 3) continue;
    const n = shapeCells(room.shape).length > DEBRIS_BIG_ROOM ? 2 : 1;
    const rng = debris.fork(`room-${room.id}`);
    const beached = adder.scatter(room, rng, 'flotsam', n, 'wall');
    if (beached < n) adder.scatter(room, rng, 'flotsam', n - beached, 'scatter');
  }
  return adder.props;
}

/** Fissure au sol (spec lieux et états §7) : tracé fin ramifié, en coordonnées du plan, contenu dans sa case. */
export interface Crack { x: number; y: number; d: string }
/**
 * Éboulis d'un couloir : `cells` (1 à 3 cases droites du couloir, de gauche à droite ou de haut en bas), pierres
 * contre la paroi `back`, passage étroit le long de l'autre côté.
 */
export interface Rockfall { corridorId: number; cells: Point[]; back: Side }
/** Rails d'un wagonnet (Mine, En activité) : cases droites, de gauche à droite ou de haut en bas. */
export interface Rail { roomId: number; cells: Point[]; horizontal: boolean }

/** Une fissure pour environ `1 / CRACK_RATE` cases libres. */
const CRACK_RATE = 1 / 6;
/** Marge d'une fissure au bord de sa case : elle tient dans un carré de `1 - 2 × CRACK_MARGIN`. */
const CRACK_MARGIN = 0.07;

/**
 * Fissure d'une case : un tronc de 4 ou 5 traits en zigzag, une ou deux branches courtes, puis le tout ramené dans
 * la case (réduit s'il le faut, placé au hasard dans la place qui reste).
 */
function crackAt(x: number, y: number, rng: Rng): Crack {
  let u = 0, v = 0, a = rng.next() * 2 * Math.PI;
  const trunk: [number, number][] = [[0, 0]];
  const n = rng.int(4, 5);
  for (let i = 0; i < n; i++) {
    a += (i % 2 ? 1 : -1) * (0.25 + rng.next() * 0.45);
    const l = 0.1 + rng.next() * 0.08;
    u += Math.cos(a) * l; v += Math.sin(a) * l;
    trunk.push([u, v]);
  }
  const lines: [number, number][][] = [trunk];
  let branches = 0;
  for (let i = 1; i < trunk.length - 1 && branches < 2; i++) {
    if (!rng.chance(0.45)) continue;
    branches++;
    const [bu, bv] = trunk[i]!;
    const [pu, pv] = trunk[i - 1]!;
    let ca = Math.atan2(bv - pv, bu - pu) + (rng.chance(0.5) ? 1 : -1) * (0.6 + rng.next() * 0.5);
    const br: [number, number][] = [[bu, bv]];
    for (let k = rng.int(1, 2); k > 0; k--) {
      ca += (rng.next() - 0.5) * 0.6;
      const l = 0.06 + rng.next() * 0.06;
      const [lu, lv] = br[br.length - 1]!;
      br.push([lu + Math.cos(ca) * l, lv + Math.sin(ca) * l]);
    }
    lines.push(br);
  }
  const all = lines.flat();
  const u0 = Math.min(...all.map((q) => q[0])), u1 = Math.max(...all.map((q) => q[0]));
  const v0 = Math.min(...all.map((q) => q[1])), v1 = Math.max(...all.map((q) => q[1]));
  const room = 1 - 2 * CRACK_MARGIN;
  const k = Math.min(1, room / Math.max(u1 - u0, v1 - v0, 0.01));
  const ou = CRACK_MARGIN + rng.next() * (room - (u1 - u0) * k), ov = CRACK_MARGIN + rng.next() * (room - (v1 - v0) * k);
  const pt = ([pu, pv]: [number, number]) => `${f(x + ou + (pu - u0) * k)} ${f(y + ov + (pv - v0) * k)}`;
  return { x, y, d: lines.map((l) => 'M' + l.map(pt).join('L')).join('') };
}

/**
 * Fissures de l'état À l'abandon (spec lieux et états §7) : chaque case libre des salles (hors cages d'escalier
 * et cour) et des couloirs en reçoit une avec une chance `CRACK_RATE` ; ni case partielle, ni porte, ni case du
 * numéro (`labelCells`, sans marge). Tirages sur `fork('decor').fork('state').fork('cracks').fork('room-<id>')`
 * et `fork('corridor-<id>')`.
 */
export function crackLayout(level: Level, seed: string, partial: ReadonlySet<string>, labels?: ReadonlyMap<number, Rect>): Crack[] {
  const root = new Rng(seed).fork('decor').fork('state').fork('cracks');
  const blocked = new Set<string>([...partial, ...level.doors.map((d) => pointKey(d.at))]);
  for (const r of level.rooms) for (const k of labelCells(r, 0, labels?.get(r.id))) blocked.add(k);
  const out: Crack[] = [];
  const zone = (cells: readonly Point[], rng: Rng) => {
    for (const c of cells) {
      const k = pointKey(c);
      if (blocked.has(k)) continue;
      blocked.add(k);
      if (rng.chance(CRACK_RATE)) out.push(crackAt(c.x, c.y, rng));
    }
  };
  for (const r of level.rooms) if (hall(r)) zone(shapeCells(r.shape), root.fork(`room-${r.id}`));
  for (const c of level.corridors) zone(c.cells, root.fork(`corridor-${c.id}`));
  return out;
}

/** Plus petit couloir qui peut recevoir un éboulis, et longueur visée de l'éboulis. */
const ROCKFALL_MIN_CORRIDOR = 4;
const ROCKFALL_CELLS = 3;

/**
 * Éboulis de l'état À l'abandon (spec lieux et états §7) : un par plan, `ROCKFALL_CELLS` cases droites (moins s'il
 * le faut) d'un couloir d'au moins `ROCKFALL_MIN_CORRIDOR` cases, le long d'une paroi droite (`back`), loin de ses
 * bouts (ni porte, ni salle à côté) ; les pierres s'appuient sur cette paroi et laissent un passage le long de
 * l'autre côté du couloir : il ne coupe rien. Tirage sur `fork('decor').fork('state').fork('rockfall')` ; null sans couloir qui
 * convienne.
 */
export function rockfallLayout(level: Level, seed: string): Rockfall | null {
  const floor = floorOwners(level);
  const ends = new Set(level.doors.map((d) => pointKey(d.at)));
  for (const r of level.rooms) for (const c of shapeCells(r.shape)) ends.add(pointKey(c));
  const wall = (x: number, y: number, side: Side) => !floor.has(`${x + SIDE_VEC[side][0]},${y + SIDE_VEC[side][1]}`);
  const nearEnd = (x: number, y: number) => ends.has(`${x},${y}`) || ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
    .some(([dx, dy]) => ends.has(`${x + dx},${y + dy}`));
  for (let len = ROCKFALL_CELLS; len >= 1; len--) {
    const runs: Rockfall[] = [];
    for (const cor of level.corridors) {
      if (cor.cells.length < ROCKFALL_MIN_CORRIDOR) continue;
      const mine = new Set(cor.cells.map(pointKey));
      for (const c of cor.cells) {
        for (const back of SIDES) {
          const horizontal = back === 'n' || back === 's';
          const cells = Array.from({ length: len }, (_, k) => (horizontal ? { x: c.x + k, y: c.y } : { x: c.x, y: c.y + k }));
          if (cells.every((p) => mine.has(pointKey(p)) && wall(p.x, p.y, back) && !nearEnd(p.x, p.y))) {
            runs.push({ corridorId: cor.id, cells, back });
          }
        }
      }
    }
    if (runs.length === 0) continue;
    const rng = new Rng(seed).fork('decor').fork('state').fork('rockfall');
    return rng.pick(runs);
  }
  return null;
}

/** Rails : au plus `RAIL_REACH` cases de part et d'autre du wagonnet. */
const RAIL_REACH = 2;

/**
 * Wagonnets sur rails (Mine, En activité, spec lieux et états §7) : chaque wagonnet est tourné dans l'axe où la
 * voie libre est la plus longue (à égalité, son axe), sur des rails de 2 à `2 × RAIL_REACH + 1` cases ; les rails
 * passent sur des cases de la salle sans objet, hors du numéro, des ouvertures et des cases partielles, et ne
 * se croisent pas. Sans voie d'au moins deux cases, le wagonnet reste tel quel, sans rails. Aucun tirage. Les rails
 * évitent aussi les cases `keepFree` (zones d'escalier et leurs abords).
 */
export function layRails(level: Level, props: readonly PlacedProp[], partial: ReadonlySet<string>, keepFree: ReadonlySet<string> = new Set(), pillarRooms: readonly number[] = []): { props: PlacedProp[]; rails: Rail[] } {
  const owners = floorOwners(level);
  const pillars = pillarFootprint(level.rooms.filter(r => pillarRooms.includes(r.id)).flatMap(r => pillarCenters(r, level)));
  const taken = new Set([...props.flatMap(cellKeys), ...keepFree, ...pillars]);
  const rails: Rail[] = [];
  const out = props.map((p) => {
    if (p.prop !== 'minecart') return p;
    const room = level.rooms.find((r) => r.id === p.roomId)!;
    const label = labelCells(room, 0);
    const openings = new Set(openingsOf(room, owners).map(pointKey));
    const inRoom = new Set(shapeCells(room.shape).map(pointKey));
    const ok = (x: number, y: number) => {
      const k = `${x},${y}`;
      return inRoom.has(k) && !partial.has(k) && !taken.has(k) && !label.has(k) && !openings.has(k);
    };
    const run = (horizontal: boolean): Point[] => {
      const [dx, dy] = horizontal ? [1, 0] : [0, 1];
      let lo = 0, hi = 0;
      while (lo > -RAIL_REACH && ok(p.x + dx * (lo - 1), p.y + dy * (lo - 1))) lo--;
      while (hi < RAIL_REACH && ok(p.x + dx * (hi + 1), p.y + dy * (hi + 1))) hi++;
      return Array.from({ length: hi - lo + 1 }, (_, k) => ({ x: p.x + dx * (lo + k), y: p.y + dy * (lo + k) }));
    };
    const wasHorizontal = p.rot === 90 || p.rot === 270;
    const h = run(true), v = run(false);
    const horizontal = h.length === v.length ? wasHorizontal : h.length > v.length;
    const cells = horizontal ? h : v;
    if (cells.length < 2) return p;
    for (const c of cells) taken.add(pointKey(c));
    rails.push({ roomId: p.roomId, cells, horizontal });
    const rot = horizontal === wasHorizontal ? p.rot : horizontal ? 90 : 0;
    return { ...p, rot };
  });
  return { props: out, rails };
}
