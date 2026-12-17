/**
 * Opérations sur une pile de niveaux (spec multi-niveaux §5.3, §5.5, §6.3, §7, §10) : génération de tous les
 * niveaux, ajout, retrait, relance, changement de réglage, nouveau donjon, forme des escaliers. Fonctions pures : la
 * pile reçue n'est jamais modifiée.
 *
 * Ce qui fixe la génération d'un niveau :
 * - un rez-de-chaussée sans contour enregistré est généré seul, exactement comme aujourd'hui (`generate`), quels que
 *   soient ses escaliers : il n'a pas été régénéré depuis l'ajout de son premier voisin. Son contour est alors figé
 *   implicitement, c'est `contourOf` de son plan (il ne dépend que de ses réglages) ;
 * - tout autre niveau est généré dans son contour, autour de ses escaliers (`generateLevel`, `multi`), sauf ceux dont
 *   l'extrémité a été posée dans son plan existant et qui ne l'a pas régénéré depuis (`Stairway.placed`).
 * Relancer un niveau, ou changer un réglage qui touche son tracé, enregistre son contour et fait de tous ses escaliers
 * des ancres ; un niveau seul relancé retrouve un contour libre.
 */
import { assignFunctions } from '../decor/assign';
import { getTheme } from '../decor/themes';
import { MIN_SIDE } from '../gen/building/cut';
import { bandRects, MIN_COURT, MIN_HW, pickFootprint } from '../gen/building/footprint';
import { canonicalRect, entranceSide } from '../gen/building/orient';
import { around, contourRect } from '../gen/fallback';
import { contourOf, generateLevel, generationOrientation, nearestSide, workSide, type LevelConstraints } from '../gen/level';
import { allowedZone, contourHolds, drawUpperBands, placeStairway, reachableRooms } from '../gen/stairPlacement';
import { pointKey, rectCells, rectInside, rectsOverlap, sameRect, type Point, type Rect, type Side } from './geometry';
import { CAVE_MODES, type Dungeon, type GenerationParams, type GenerationWarning, type Level } from './model';
import { DEFAULT_PARAMS, normalizeParams, paramsToQuery, planKey } from './params';
import { canHavePillars, retouchesFromQuery } from './retouches';
import { Rng } from './rng';
import { shapeCells } from './shapes';
import { innerFloor, MAX_LEVELS, stairLetters, type DungeonStack, type FrozenContour, type KeptZones, type LevelSpec, type Stairway } from './stack';

/** Côté d'une zone d'escalier. */
const ZONE = 3;
/** Contour enregistré utilisable : zone d'au moins 7×7 (une zone 3×3 et ses abords), côtés de 400 cases au plus. */
const MIN_CONTOUR = 7;
const MAX_CONTOUR = 400;
/** Contours de bâtiment essayés pour un nouveau niveau symétrique (le premier qui tient ses escaliers sans secours). */
const CONTOUR_TRIES = 6;
/** Tirages d'emprise dans une zone : facteurs de l'aire visée, deux tirages chacun. */
const BAND_SCALES = [1, 0.85, 1.15, 0.72, 1.3, 0.61];
/** Nouvel étage : 60 % des salles du voisin, au moins 4. */
const UPPER_ROOMS = 0.6;
const MIN_UPPER_ROOMS = 4;
const CACHE_SIZE = 64;
/**
 * Salles de plus pour la zone de travail d'un niveau créé avec la pièce ronde d'un colimaçon (§6.1 bis) : la pièce et
 * sa seule sortie gênent la croissance ; mesuré sur 60 tours (taux de « salles en moins » revenu à celui d'avant).
 */
const SPIRAL_ROOMS = 4;

export type StairKind = 'stairs' | 'spiral' | 'ladder' | 'shaft' | 'ramp';

export interface StackResult {
  /** Niveaux générés, du plus haut au plus bas. */
  levels: Map<number, Dungeon>;
  warnings: { floor: number; warning: GenerationWarning }[];
  /** Escaliers respectés (ceux de la pile, moins ceux d'un lien abîmé : zone hors d'un contour, chevauchement…). */
  stairways: Stairway[];
  /**
   * Identité du plan de chaque niveau : ses réglages de tracé (`planKey`) et, s'il n'est pas généré seul, les
   * contraintes de sa génération (contour figé, zones d'escalier imposées). Même identité ⇒ même plan.
   */
  planIdentities: Map<number, string>;
}

// Niveaux déjà générés, par réglages et contraintes.
const cache = new Map<string, Dungeon>();

function cachedLevel(params: GenerationParams, c?: LevelConstraints): Dungeon {
  const key = JSON.stringify([paramsToQuery(params), c ?? null]);
  let d = cache.get(key);
  if (!d) {
    d = generateLevel(params, c);
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
    cache.set(key, d);
  }
  return d;
}

/**
 * Génère tous les niveaux de la pile. Les donjons renvoyés sont partagés (cache) : en lecture seule. Les escaliers d'un lien abîmé sont écartés sans erreur : niveaux absents ou non
 * voisins, doublon, zones qui ne sont pas des 3×3, zone à moins d'une case du bord du contour d'un de ses niveaux
 * (ou dans la roche d'un contour de bâtiment), zones qui se chevauchent sur un niveau, extrémité posée qui n'est plus
 * sur le sol d'une salle accessible. Un contour inutilisable (trop petit, bandes invalides) est ignoré.
 */
export function generateStack(stack: DungeonStack): StackResult {
  const done = new Map<number, Dungeon>();
  const contours = new Map<number, FrozenContour | undefined>();
  for (const spec of stack.levels) {
    if (isFree(spec)) {
      const d = cachedLevel(spec.params);
      done.set(spec.floor, d);
      contours.set(spec.floor, contourOf(d));
    } else {
      contours.set(spec.floor, usableContour(spec.contour));
    }
  }
  let stairways = validStairways(stack, contours);
  const orientation = groundSide(contours);
  // du rez-de-chaussée vers les extrémités : l'extrémité posée d'un escalier est vérifiée sur son niveau intérieur
  // avant la génération du niveau extérieur, qui l'a pour ancre
  const order = [...stack.levels].sort((a, b) => Math.abs(a.floor) - Math.abs(b.floor));
  const planIdentities = new Map<number, string>();
  for (const spec of order) {
    const free = done.has(spec.floor);
    const c = free ? undefined : constraints(spec.floor, contours.get(spec.floor), stairways, orientation, spec.kept);
    planIdentities.set(spec.floor, JSON.stringify([planKey(spec.params), c ? identityConstraints(spec.params, c) : null]));
    const d = done.get(spec.floor) ?? cachedLevel(spec.params, c);
    done.set(spec.floor, d);
    const lv = d.levels[0]!;
    stairways = stairways.filter((s) => {
      const loose = (s.upper === spec.floor || s.lower === spec.floor) && (free || placedOn(s, spec.floor));
      return !loose || s.at.every((r) => onAccessibleFloor(lv, r));
    });
  }
  const levels = new Map(stack.levels.map((l) => [l.floor, done.get(l.floor)!]));
  const warnings = [...levels].flatMap(([floor, d]) => d.warnings.map((warning) => ({ floor, warning })));
  return { levels, warnings, stairways, planIdentities };
}

/**
 * Ajoute un étage (`up`) ou un sous-sol (`down`) au bout de la pile ; 5 niveaux au plus. Il reprend les réglages du
 * voisin : un étage au-dessus d'un niveau symétrique est donc symétrique par défaut (le MJ peut le décocher).
 */
export function addLevel(stack: DungeonStack, direction: 'up' | 'down', seedFor: (floor: number) => string): DungeonStack {
  if (stack.levels.length >= MAX_LEVELS) return stack;
  const n = edge(stack, direction);
  const floor = n.floor + (direction === 'up' ? 1 : -1);
  const params: GenerationParams = { ...n.params, seed: seedFor(floor), entrance: DEFAULT_PARAMS.entrance };
  if (direction === 'up') params.roomCount = Math.max(MIN_UPPER_ROOMS, Math.round(UPPER_ROOMS * n.params.roomCount));
  const ambiance = { ...n.ambiance, environment: direction === 'up' ? n.ambiance.environment : 'underground' as const };
  return insertLevel(stack, direction, params, ambiance);
}

/**
 * Retire le niveau le plus haut ou le plus bas (jamais le rez-de-chaussée) et son escalier ; sinon pile inchangée. Le
 * voisin ne bouge jamais : si l'escalier était une ancre de sa génération, ses zones y restent (`LevelSpec.kept`).
 */
export function removeLevel(stack: DungeonStack, floor: number): DungeonStack {
  const top = stack.levels[0]?.floor;
  const bottom = stack.levels[stack.levels.length - 1]?.floor;
  if (floor === 0 || (floor !== top && floor !== bottom)) return stack;
  const keep = (l: LevelSpec): LevelSpec => {
    const s = stack.stairways.find((x) => (x.upper === floor && x.lower === l.floor) || (x.lower === floor && x.upper === l.floor));
    if (!s || isFree(l) || placedOn(s, l.floor)) return l;
    const at = s.at.map((r) => ({ ...r }));
    return { ...l, kept: [...(l.kept ?? []), s.spiral ? { at, spiral: true } : { at }] };
  };
  const out: DungeonStack = {
    levels: stack.levels.filter((l) => l.floor !== floor).map(keep),
    stairways: stack.stairways.filter((s) => s.upper !== floor && s.lower !== floor).map(copyStairway),
  };
  stairLetters(out);
  return out;
}

/**
 * Relance un niveau : nouvelle seed, retouches et zones gardées effacées (les siennes seulement). Avec des voisins,
 * son contour est enregistré tel qu'il est et ses escaliers deviennent des ancres ; seul, il retrouve un contour libre.
 */
export function rerollLevel(stack: DungeonStack, floor: number, seed: string): DungeonStack {
  const spec = stack.levels.find((l) => l.floor === floor);
  if (!spec) return stack;
  const params = { ...spec.params, seed };
  const { contour: _freed, kept: _cleared, ...rest } = spec;
  if (stack.levels.length === 1) return { levels: [{ ...rest, params, retouchesQuery: '' }], stairways: [] };
  const gen = generateStack(stack);
  const contour = withSide(stack, gen, floor, usableContour(spec.contour) ?? contourOf(gen.levels.get(floor)!), params);
  return {
    levels: replace(stack, { ...rest, params, retouchesQuery: '', contour }),
    stairways: anchored(gen.stairways, floor),
  };
}

/**
 * Change les réglages et l'ambiance d'un niveau, sans toucher aux autres. Un changement qui touche le tracé
 * (`planKey`) d'un niveau qui a des voisins (ou un contour) le régénère dans son contour, autour de tous ses
 * escaliers (§5.3) : bandes → rectangle englobant s'il n'est plus symétrique ; zone → bandes tirées dans la zone et
 * qui contiennent ses escaliers s'il le devient (à défaut, la zone reste et la génération peut passer en secours).
 * Un étage non symétrique au-dessus d'un bâtiment prend les bandes de celui-ci : son sol reste dans leur sol
 * (`floorIn` de la génération), donc dans l'emprise du dessous (choix B : sa symétrie ne suit que son réglage).
 * Les retouches ne sont pas touchées ici : l'interface les vide pour un niveau dont l'identité du plan
 * (`StackResult.planIdentities`) change.
 */
export function updateLevel(stack: DungeonStack, floor: number, params: GenerationParams, ambiance: LevelSpec['ambiance']): DungeonStack {
  const spec = stack.levels.find((l) => l.floor === floor);
  if (!spec) return stack;
  if (planKey(spec.params) === planKey(params) || (stack.levels.length === 1 && !spec.contour)) {
    return { levels: replace(stack, { ...spec, params, ambiance }), stairways: stack.stairways };
  }
  const gen = generateStack(stack);
  const stairways = anchored(gen.stairways, floor);
  let contour = usableContour(spec.contour) ?? contourOf(gen.levels.get(floor)!);
  const symmetric = normalizeParams(params).symmetric;
  const below = floor > 0 ? contourBelow(stack, gen, floor) : undefined;
  if (!symmetric && below?.kind === 'bands') contour = allowedZone(below, 'up');
  else if (contour.kind === 'bands' && !symmetric) contour = { kind: 'zone', rect: contourRect(contour) };
  else if (contour.kind === 'zone' && symmetric) contour = bandsFor(stack, gen, floor, contour.rect, params, stairways) ?? contour;
  contour = withSide(stack, gen, floor, contour, params);
  const { kept: _cleared, ...rest } = spec;
  // le rez-de-chaussée change : les zones symétriques des autres niveaux gardent le bord qu'elles suivaient (§6.1)
  const others = floor !== 0 ? stack : {
    ...stack,
    levels: stack.levels.map((l) => (l.floor !== 0 && l.contour ? { ...l, contour: withSide(stack, gen, l.floor, l.contour, l.params) } : l)),
  };
  return { levels: replace(others, { ...rest, params, ambiance, contour }), stairways };
}

/** Contour du niveau sous l'étage `floor` (enregistré, sinon celui de son plan) ; undefined sans niveau dessous. */
function contourBelow(stack: DungeonStack, gen: StackResult, floor: number): FrozenContour | undefined {
  const spec = stack.levels.find((l) => l.floor === floor - 1);
  return spec && (usableContour(spec.contour) ?? contourOf(gen.levels.get(spec.floor)!));
}

/**
 * Contour à enregistrer pour un niveau : la zone d'un niveau symétrique hors du rez-de-chaussée garde son bord
 * d'entrée (§6.1), celui que suit sa génération à cet instant : le sien s'il en a un, sinon celui du rez-de-chaussée
 * symétrique ou le bord de la zone le plus proche de son arrivée (`frameOf`) ; les autres zones n'en ont pas.
 */
function withSide(stack: DungeonStack, gen: StackResult, floor: number, contour: FrozenContour, params: GenerationParams): FrozenContour {
  if (contour.kind !== 'zone') return contour;
  const { side: own, ...zone } = contour;
  if (floor === 0 || !normalizeParams(params).symmetric) return zone;
  if (own) return contour;
  const arrival = gen.stairways.find((s) => isArrival(s, floor))?.at[0];
  const side = groundSideOf(stack, gen) ?? (arrival ? nearestSide(zone.rect, arrival) : undefined);
  return side ? { ...zone, side } : zone;
}

/**
 * Bandes d'un niveau qui devient symétrique dans sa zone `zone` (§5.3) : elles contiennent ses escaliers et le sol de
 * l'étage du dessus, qui ne bouge pas (§6.3 ; ses bandes sont essayées d'abord, s'il en a) ; la première qui tient
 * sans génération de secours, sinon la première ; undefined si aucune.
 */
function bandsFor(
  stack: DungeonStack, gen: StackResult, floor: number, zone: Rect, params: GenerationParams, stairways: readonly Stairway[],
): FrozenContour | undefined {
  const mine = stairways.filter((s) => s.upper === floor || s.lower === floor);
  const arrival = mine.find((s) => isArrival(s, floor))?.at[0] ?? mine[0]?.at[0];
  const rng = new Rng(params.seed).fork('contour');
  const orientation = floor === 0 ? undefined : groundSideOf(stack, gen);
  const side = floor === 0 ? entranceSide(rng.fork('orientation'), params.entrance)
    : orientation ?? (arrival ? nearestSide(zone, arrival) : 's');
  const zones = dedupe(mine.flatMap((s) => s.at));
  const above = stack.levels.find((l) => l.floor === floor + 1);
  const cover = above ? floorCells(gen.levels.get(above.floor)!.levels[0]!) : [];
  const aboveBands = above ? usableContour(above.contour) : undefined;
  const holdsAll = (c: FrozenContour) => zones.every((r) => contourHolds(c, r)) && cover.every((p) => contourHolds(c, { ...p, w: 1, h: 1 }));
  const own = aboveBands?.kind === 'bands' && holdsAll(aboveBands) ? [aboveBands] : [];
  const candidates = [...own, ...bandsInZone(rng, zone, params, side, zones, cover)];
  return firstHolding(candidates, (c) => constraints(floor, c, stairways, orientation), params);
}

/**
 * Nouveau donjon : nouvelles seeds pour tous les niveaux (mêmes réglages et ambiances, retouches effacées), puis
 * escaliers et contours reconstruits en ajoutant les niveaux un par un : rez-de-chaussée, étages en montant,
 * sous-sols en descendant. Chaque niveau garde sa symétrie (choix B) : la règle « symétrique par défaut » d'un
 * nouvel étage (`addLevel`) ne s'applique pas ici.
 */
export function newDungeon(stack: DungeonStack, seedFor: (floor: number) => string): DungeonStack {
  const ground = stack.levels.find((l) => l.floor === 0) ?? stack.levels[0]!;
  let out: DungeonStack = {
    levels: [{ floor: 0, params: { ...ground.params, seed: seedFor(0) }, ambiance: ground.ambiance, retouchesQuery: '' }],
    stairways: [],
  };
  const ups = stack.levels.filter((l) => l.floor > 0).sort((a, b) => a.floor - b.floor);
  const downs = stack.levels.filter((l) => l.floor < 0).sort((a, b) => b.floor - a.floor);
  for (const l of ups) out = insertLevel(out, 'up', { ...l.params, seed: seedFor(l.floor) }, l.ambiance);
  for (const l of downs) out = insertLevel(out, 'down', { ...l.params, seed: seedFor(l.floor) }, l.ambiance);
  return out;
}

/**
 * Forme d'un escalier, d'après le niveau du haut (§7), première règle qui s'applique : bâtiment symétrique →
 * `stairs` ; Tour de sorcier → `spiral` ; Repaire gobelin ou état « À l'abandon » → `ladder` ; Mine → `ramp` ;
 * Caverne ou modes Grottes et Caverne → `shaft` ; autre niveau taillé → `stairs`.
 */
export function stairKind(upper: LevelSpec): StairKind {
  const p = normalizeParams(upper.params);
  const { theme, state } = upper.ambiance;
  if (p.symmetric) return 'stairs';
  if (theme === 'wizard') return 'spiral';
  if (theme === 'goblin' || state === 'ruined') return 'ladder';
  if (theme === 'mine') return 'ramp';
  if (theme === 'cave' || p.roomShapes === 'caves' || p.roomShapes === 'cavern') return 'shaft';
  return 'stairs';
}

/**
 * Ajoute au bout de la pile un niveau de réglages `params` (§5.5) : zone de l'escalier choisie sur le voisin sans le
 * modifier (`placeStairway`, fonctions et piliers actuels ; colimaçon, `Stairway.spiral`, si le niveau du haut est
 * alors une Tour de sorcier : fixé ici, jamais recalculé), contour tiré dans la zone permise (§6.3) et qui contient
 * cette zone. Un étage n'est jamais en grottes (→ Variées) ; sa symétrie est celle de `asked` (choix B).
 */
function insertLevel(stack: DungeonStack, direction: 'up' | 'down', asked: GenerationParams, ambiance: LevelSpec['ambiance']): DungeonStack {
  const gen = generateStack(stack);
  const n = edge(stack, direction);
  const floor = n.floor + (direction === 'up' ? 1 : -1);
  const nDungeon = gen.levels.get(n.floor)!;
  const nLevel = nDungeon.levels[0]!;
  const nContour = usableContour(n.contour) ?? contourOf(nDungeon);
  const theme = n.ambiance.theme;
  const retouches = retouchesFromQuery(n.retouchesQuery, nLevel, canHavePillars, theme === 'none' ? undefined : getTheme(theme));
  const params = { ...asked };
  if (direction === 'up' && CAVE_MODES.has(params.roomShapes)) params.roomShapes = 'varied';
  const spiral = stairKind(direction === 'up' ? { floor, params, ambiance, retouchesQuery: '' } : n) === 'spiral';
  const onN = [...gen.stairways.filter((s) => s.upper === n.floor || s.lower === n.floor), ...(n.kept ?? [])];
  const at = placeStairway(nLevel, {
    theme,
    direction,
    spiral,
    functions: theme === 'none' ? new Map() : assignFunctions(nLevel, getTheme(theme), n.params.seed, retouches.functions),
    existing: onN.flatMap((s) => s.at),
    spiralZones: onN.filter((s) => s.spiral).flatMap((s) => s.at),
    pillarRooms: retouches.pillars,
    contour: nContour,
  });
  const stair: Stairway = { id: '', upper: Math.max(n.floor, floor), lower: Math.min(n.floor, floor), at, placed: true };
  if (spiral) stair.spiral = true;
  const contour = newContour(stack, gen, nContour, direction, floor, normalizeParams(params), stair);
  const level: LevelSpec = { floor, params, ambiance, retouchesQuery: '', contour };
  const out: DungeonStack = {
    levels: direction === 'up' ? [level, ...stack.levels] : [...stack.levels, level],
    stairways: [...gen.stairways.map(copyStairway), stair].sort((a, b) => b.upper - a.upper),
  };
  stairLetters(out);
  return out;
}

/**
 * Contour d'un nouveau niveau : symétrique, des bandes (au-dessus d'un bâtiment, tirées dans ses bandes par
 * `drawUpperBands` ; sinon tirées dans la zone permise, orientées comme le rez-de-chaussée symétrique ou vers la zone
 * d'arrivée), la première qui tient l'escalier sans génération de secours ; non symétrique au-dessus d'un bâtiment,
 * ses bandes (le sol de l'étage y reste, `floorIn`) ; sinon la zone de travail habituelle du mode centrée sur
 * l'escalier, rognée à la zone permise.
 */
function newContour(
  stack: DungeonStack, gen: StackResult, nContour: FrozenContour, direction: 'up' | 'down', floor: number, params: GenerationParams, stair: Stairway,
): FrozenContour {
  const allowed = contourRect(allowedZone(nContour, direction));
  if (params.symmetric) {
    const rng = new Rng(params.seed).fork('contour');
    const orientation = groundSideOf(stack, gen);
    const side = orientation ?? nearestSide(allowed, stair.at[0]!);
    const candidates = direction === 'up' && nContour.kind === 'bands'
      ? Array.from({ length: CONTOUR_TRIES }, (_, k) => drawUpperBands(rng.fork(`upper#${k}`), nContour, params.roomCount, stair.at))
      : bandsInZone(rng, allowed, params, side, stair.at);
    const unique = [...new Map(candidates.map((c) => [JSON.stringify(c), c])).values()];
    const chosen = firstHolding(unique, (c) => constraints(floor, c, [stair], orientation), params);
    if (chosen) return chosen;
  }
  if (!params.symmetric && direction === 'up' && nContour.kind === 'bands') return allowedZone(nContour, 'up');
  // pièce ronde d'un colimaçon : hors du nombre de salles, elle prend la place d'autres salles (§6.1 bis)
  const sized = stair.spiral ? { ...params, roomCount: params.roomCount + SPIRAL_ROOMS } : params;
  const rect = clip(around(stair.at, Math.round(workSide(sized))), allowed);
  if (!params.symmetric) return { kind: 'zone', rect };
  return { kind: 'zone', rect, side: groundSideOf(stack, gen) ?? nearestSide(rect, stair.at[0]!) };
}

/** Premier contour dont la génération ne passe pas en secours ; à défaut le premier ; undefined sans contour. */
function firstHolding(
  candidates: readonly FrozenContour[], constraintsFor: (c: FrozenContour) => LevelConstraints, params: GenerationParams,
): FrozenContour | undefined {
  return candidates.find((c) => !cachedLevel(params, constraintsFor(c)).warnings.some((w) => w.code === 'stair-fallback')) ?? candidates[0];
}

/**
 * Emprises d'un bâtiment `params` orientées vers `side` et placées dans `zone`, chacune à la position qui met les
 * zones `mustContain` et les cases `cover` dans le sol d'une bande (zones hors de la colonne d'axe de préférence), la
 * plus centrée.
 */
function bandsInZone(
  rng: Rng, zone: Rect, params: GenerationParams, side: Side, mustContain: readonly Rect[], cover: readonly Point[] = [],
): FrozenContour[] {
  const out: FrozenContour[] = [];
  for (let k = 0; k < 2 * BAND_SCALES.length && out.length < CONTOUR_TRIES; k++) {
    const bands = pickFootprint(rng.fork(`bands#${k}`), params.footprint, params.roomCount, BAND_SCALES[k >> 1]!);
    const { axis, rects, bounds } = bandRects(bands);
    const across = side === 'e' || side === 'w';
    const [w, h] = across ? [bounds.h, bounds.w] : [bounds.w, bounds.h];
    if (w > zone.w || h > zone.h) continue;
    const toCanonical = canonicalRect(side, bounds.w, bounds.h);
    let best: { x: number; y: number; score: number } | null = null;
    for (let y = zone.y; y + h <= zone.y + zone.h; y++) {
      for (let x = zone.x; x + w <= zone.x + zone.w; x++) {
        const local = mustContain.map((r) => toCanonical({ ...r, x: r.x - x, y: r.y - y }));
        if (!local.every((r) => rects.some((q) => rectInside(r, q)))) continue;
        if (!cover.every((p) => { const c = toCanonical({ x: p.x - x, y: p.y - y, w: 1, h: 1 }); return rects.some((q) => rectInside(c, q)); })) continue;
        const onAxis = local.some((r) => r.x <= axis && r.x + r.w > axis) ? 1 : 0;
        const score = onAxis * 1e6 + Math.hypot(x + w / 2 - (zone.x + zone.w / 2), y + h / 2 - (zone.y + zone.h / 2));
        if (!best || score < best.score) best = { x, y, score };
      }
    }
    if (best) out.push({ kind: 'bands', bands, side, origin: { x: best.x, y: best.y } });
  }
  return out;
}

/**
 * Contraintes de génération d'un niveau : ses escaliers sauf ceux posés dans son plan, et ses zones gardées
 * d'escaliers retirés (dans le contour, sans chevaucher autrement une autre zone). L'arrivée en tête, puis par
 * position : l'ordre ne dépend pas de la provenance d'une zone, si bien que garder la zone d'un escalier retiré
 * redonne exactement les mêmes contraintes. Ancres en colimaçon (§6.1 bis) : d'après la marque `spiral` de
 * l'escalier ou de la zone gardée, jamais d'après le lieu actuel (§7). Orientation d'un plan symétrique tiré dans une
 * zone : le bord figé de la zone (`withSide`) ; à défaut (lien d'avant), `groundOrientation`, celle du rez-de-chaussée.
 */
function constraints(
  floor: number, contour: FrozenContour | undefined, stairways: readonly Stairway[], groundOrientation: Side | undefined, kept: readonly KeptZones[] = [],
): LevelConstraints {
  const orientation = contour?.kind === 'zone' && contour.side ? contour.side : groundOrientation;
  const mine = stairways.filter((s) => (s.upper === floor || s.lower === floor) && !placedOn(s, floor));
  const busy = stairways.filter((s) => s.upper === floor || s.lower === floor).flatMap((s) => s.at);
  const keptOk = kept.filter((g) => g.at.every((r) => r.w === ZONE && r.h === ZONE && (!contour || contourHolds(contour, r))
    && !busy.some((b) => !sameRect(b, r) && rectsOverlap(b, r))));
  const groups = [
    ...mine.map((s) => ({ at: s.at, arrival: isArrival(s, floor), spiral: s.spiral === true })),
    ...keptOk.map((g) => ({ at: g.at, arrival: false, spiral: g.spiral === true })),
  ].sort((a, b) => Number(b.arrival) - Number(a.arrival) || a.at[0]!.y - b.at[0]!.y || a.at[0]!.x - b.at[0]!.x);
  const anchors: LevelConstraints['anchors'] = [];
  const taken: { rect: Rect; spiral: boolean }[] = [];
  for (const g of groups) {
    // colimaçon d'une tour : la même zone porte les deux escaliers d'un niveau du milieu ; seuls deux colimaçons
    // partagent une zone
    const clash = (t: { rect: Rect; spiral: boolean }, r: Rect) => rectsOverlap(t.rect, r) && !(sameRect(t.rect, r) && t.spiral && g.spiral);
    if (g.at.some((r) => taken.some((t) => clash(t, r)))) continue;
    const at = g.at.filter((r) => !taken.some((t) => sameRect(t.rect, r))).map((r) => ({ ...r }));
    taken.push(...at.map((rect) => ({ rect, spiral: g.spiral })));
    if (at.length > 0) anchors.push(g.spiral ? { at, arrival: g.arrival, kind: 'spiral' } : { at, arrival: g.arrival });
  }
  return {
    floor,
    ...(contour ? { contour } : {}),
    anchors,
    multi: true,
    ...(orientation && floor !== 0 ? { orientation } : {}),
  };
}

/**
 * Contraintes vues par l'identité d'un plan : `orientation` n'y figure que telle que la génération la lit
 * (`generationOrientation`) : absente pour un niveau non symétrique ou un contour de bandes, qui l'ignorent ; pour une
 * zone sans bord, le bord le plus proche de l'arrivée qu'elle suit déjà et que `withSide` écrit ensuite. Le bord
 * d'une zone n'agit qu'à travers cette orientation : il est retiré, si bien qu'un bord seulement écrit (lien d'avant)
 * ou une orientation ignorée qui change (rez-de-chaussée devenu bâtiment) ne change pas l'identité.
 */
function identityConstraints(params: GenerationParams, c: LevelConstraints): LevelConstraints {
  const { orientation: _read, ...rest } = c;
  const orientation = generationOrientation(params, c);
  const contour = c.contour?.kind === 'zone' ? (({ side: _side, ...zone }) => zone)(c.contour) : c.contour;
  return { ...rest, ...(contour ? { contour } : {}), ...(orientation ? { orientation } : {}) };
}

/** Escaliers retenus d'une pile, avant génération (voir `generateStack`). */
function validStairways(stack: DungeonStack, contours: ReadonlyMap<number, FrozenContour | undefined>): Stairway[] {
  const out: Stairway[] = [];
  const pairs = new Set<number>();
  const zonesOn = new Map<number, Rect[]>();
  for (const s of stack.stairways) {
    if (!contours.has(s.upper) || !contours.has(s.lower) || s.lower !== s.upper - 1 || pairs.has(s.upper)) continue;
    if (s.at.length < 1 || s.at.length > 2 || s.at.some((r) => r.w !== ZONE || r.h !== ZONE)) continue;
    if (s.at.length === 2 && rectsOverlap(s.at[0]!, s.at[1]!)) continue;
    const ends = [s.upper, s.lower];
    if (ends.some((f) => { const c = contours.get(f); return c !== undefined && !s.at.every((r) => contourHolds(c, r)); })) continue;
    if (ends.some((f) => (zonesOn.get(f) ?? []).some((z) => s.at.some((r) => !sameRect(z, r) && rectsOverlap(z, r))))) continue;
    pairs.add(s.upper);
    for (const f of ends) zonesOn.set(f, [...(zonesOn.get(f) ?? []), ...s.at]);
    out.push(copyStairway(s));
  }
  return out;
}

/** Contour enregistré utilisable par la génération, sinon undefined (lien abîmé). */
function usableContour(c: FrozenContour | undefined): FrozenContour | undefined {
  if (!c) return undefined;
  if (c.kind === 'zone') {
    const { w, h } = c.rect;
    return w >= MIN_CONTOUR && h >= MIN_CONTOUR && w <= MAX_CONTOUR && h <= MAX_CONTOUR ? c : undefined;
  }
  // mêmes exigences que `growBuilding`
  const b = c.bands;
  const last = b[b.length - 1];
  if (!last || b.length < 2 || b.some((x) => x.h < MIN_SIDE) || b.slice(1).some((x) => x.hw < MIN_HW) || b[0]!.hw < 1) return undefined;
  if (b.slice(0, -1).some((x) => x.court !== undefined)) return undefined;
  if (last.court !== undefined && (last.court < MIN_COURT || last.hw - last.court < MIN_SIDE)) return undefined;
  const { bounds } = bandRects(b);
  return bounds.w <= MAX_CONTOUR && bounds.h <= MAX_CONTOUR ? c : undefined;
}

/** Cases de sol d'un niveau : salles et couloirs. */
function floorCells(lv: Level): Point[] {
  return [...lv.rooms.flatMap((r) => shapeCells(r.shape)), ...lv.corridors.flatMap((c) => c.cells)];
}

/** Zone entièrement sur le sol d'une salle accessible depuis l'entrée. */
function onAccessibleFloor(lv: Level, r: Rect): boolean {
  const cells = rectCells(r).map(pointKey);
  const room = lv.rooms.find((x) => {
    const own = new Set(shapeCells(x.shape).map(pointKey));
    return cells.every((k) => own.has(k));
  });
  return room !== undefined && reachableRooms(lv).has(room.id);
}

/** Rez-de-chaussée généré seul (sans contour utilisable enregistré). */
const isFree = (spec: LevelSpec): boolean => spec.floor === 0 && usableContour(spec.contour) === undefined;

/** Bord d'entrée du rez-de-chaussée s'il est un bâtiment : orientation des autres niveaux symétriques (§6.1). */
function groundSide(contours: ReadonlyMap<number, FrozenContour | undefined>): Side | undefined {
  const g = contours.get(0);
  return g?.kind === 'bands' ? g.side : undefined;
}

function groundSideOf(stack: DungeonStack, gen: StackResult): Side | undefined {
  const spec = stack.levels.find((l) => l.floor === 0);
  const d = gen.levels.get(0);
  if (!spec || !d) return undefined;
  return groundSide(new Map([[0, usableContour(spec.contour) ?? contourOf(d)]]));
}

/** L'extrémité de `s` sur `floor` a été posée dans le plan existant de ce niveau, pas régénéré depuis. */
const placedOn = (s: Stairway, floor: number): boolean => s.placed === true && innerFloor(s) === floor;

/** Escalier vers le rez-de-chaussée d'un niveau autre que le rez-de-chaussée : son arrivée. */
const isArrival = (s: Stairway, floor: number): boolean => (floor > 0 ? s.upper === floor : floor < 0 ? s.lower === floor : false);

/** Copies des escaliers où les extrémités posées sur `floor` deviennent des ancres (niveau régénéré). */
function anchored(stairways: readonly Stairway[], floor: number): Stairway[] {
  return stairways.map((s) => {
    const c = copyStairway(s);
    if (placedOn(s, floor)) delete c.placed;
    return c;
  });
}

function copyStairway(s: Stairway): Stairway {
  return { ...s, at: s.at.map((r) => ({ ...r })) };
}

function edge(stack: DungeonStack, direction: 'up' | 'down'): LevelSpec {
  return direction === 'up' ? stack.levels[0]! : stack.levels[stack.levels.length - 1]!;
}

function replace(stack: DungeonStack, spec: LevelSpec): LevelSpec[] {
  return stack.levels.map((l) => (l.floor === spec.floor ? spec : l));
}

function dedupe(rects: readonly Rect[]): Rect[] {
  return rects.filter((r, i) => rects.findIndex((q) => sameRect(q, r)) === i);
}

function clip(r: Rect, to: Rect): Rect {
  const x = Math.max(r.x, to.x), y = Math.max(r.y, to.y);
  return { x, y, w: Math.min(r.x + r.w, to.x + to.w) - x, h: Math.min(r.y + r.h, to.y + to.h) - y };
}

