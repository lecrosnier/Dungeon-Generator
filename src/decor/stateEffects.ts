import type { Level } from '../core/model';
import { Rng } from '../core/rng';
import type { StateId } from './ids';
import { floorOwners } from './openings';
import { PROP_FOOTPRINT, placeItem, RoomPlacer, stateRecipe, type PlacedProp } from './place';
import { broken, RUIN_RATE, ruinProps, toppled } from './states';
import { PROP_TAG } from './tags';
import type { Theme } from './types';

/** Part des objets « stock », « mobilier » et « éclairage » gardés (spec lieux et états §7). */
export const KEEP_RATE: Readonly<Record<StateId, number>> = { active: 1, ruined: 0.6, webs: 0.7, flooded: 0.7, occupied: 1 };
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
}

/** L'état retire-t-il toujours cet objet ? (Occupé : les stocks sont pillés.) */
const alwaysRemoved = (prop: string, state: StateId): boolean => state === 'occupied' && PROP_TAG[prop] === 'stock';

/**
 * Variante d'un objet gardé : stock plein (`-full`) en activité, reste (`-remnant`) à l'abandon, en araignées
 * et en inondé, quand la variante existe ; éclairage allumé en activité et en Occupé, éteint ailleurs.
 */
function variant(p: PlacedProp, state: StateId): PlacedProp {
  const tag = PROP_TAG[p.prop];
  if (tag === 'light') return { ...p, lit: state === 'active' || state === 'occupied' };
  if (tag !== 'stock') return p;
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
 * 4. ajouts de l'état, par `additions` (gravats…), qui reçoit les objets et rend la liste complétée ;
 * 5. repli des petites salles : une salle que les effets ont vidée (elle avait des objets après la pose, elle
 *    n'en a plus hors gravats) reçoit, s'il a la place, un objet de la recette de l'état, sinon de la recette
 *    d'origine (sans les stocks en Occupé), qui subit les effets 3 ; il évite les objets déjà posés ;
 * 6. densité : les étapes 2 et 3 ne font que retirer ou remplacer des objets à la même empreinte, et le repli ne
 *    pose qu'un objet dans une salle vide, comme celui de `placeDecor` : la limite `DECOR_DENSITY` de la pose
 *    est donc tenue sans autre retrait.
 * Tirages sur `new Rng(seed).fork('decor').fork('state').fork('<effet>').fork('room-<id>')` (`keep`, `topple`,
 * `fallback`) ; la ruine garde son flux. En activité, aucun tirage.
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
  let out = props.filter((p) => {
    const tag = PROP_TAG[p.prop];
    if (tag === 'other') return true;
    if (alwaysRemoved(p.prop, state)) return false;
    return rate >= 1 || keepRng(p.roomId).chance(rate);
  });
  // 3. renversés et cassés, variantes
  if (state === 'ruined') out = ruinProps(out, seed);
  else {
    const toppleRng = perRoom(root.fork('topple'));
    out = out.map((p) => topple(p, state, toppleRng(p.roomId)));
  }
  out = out.map((p) => variant(p, state));
  // 4. ajouts
  if (additions) out = additions(out);
  // 5. repli des petites salles
  return refill(props, out, state, root.fork('fallback'), env);
}

function refill(placed: readonly PlacedProp[], props: PlacedProp[], state: StateId, root: Rng, env: StateEnv): PlacedProp[] {
  const { level, theme } = env;
  if (!theme) return props;
  const had = new Set(placed.map((p) => p.roomId));
  const has = new Set(props.filter((p) => p.prop !== 'rubble').map((p) => p.roomId));
  const emptied = level.rooms.filter((r) => had.has(r.id) && !has.has(r.id));
  if (emptied.length === 0) return props;
  const occupied = new Set(props.flatMap(cellKeys));
  const owners = floorOwners(level);
  const out = [...props];
  for (const room of emptied) {
    const fn = theme.functions.find((f) => f.id === env.functions.get(room.id));
    if (!fn) continue;
    const rng = root.fork(`room-${room.id}`);
    const placer = new RoomPlacer(level, room, rng, env.partial, owners, env.pillarRooms.includes(room.id), env.water, occupied);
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
      out.push(state === 'ruined' && PROP_TAG[p.prop] === 'furniture' && rng.chance(RUIN_RATE) ? (rng.chance(0.5) ? toppled(q, rng) : broken(q, rng)) : q);
      for (const k of cellKeys(p)) occupied.add(k);
    }
  }
  return out;
}
