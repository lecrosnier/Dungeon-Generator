import { CAVE_MODES, type Dungeon, type GenerationParams, type GenerationWarning } from '../core/model';
import { normalizeParams } from '../core/params';
import { hashString, Rng } from '../core/rng';
import { KindChooser } from './connectionKind';
import { assignDoorKinds } from './doorKinds';
import { finalize } from './finalize';
import { growLayout, workAreaSide, type Draft } from './layout';
import { addLoops } from './loops';
import { addPassageSlots, assignPassageDoors } from './passages';
import { growCavern } from './caves/cavern';
import { caveWorkAreaSide, growCaves } from './caves/chain';
import { countRooms, growBuildingAttempts } from './building/build';

/** Tentatives de croissance : la zone est agrandie de 25 % à chaque nouvelle tentative (§5.5, étape 3). */
const ATTEMPTS = 4;
const GROWTH_FACTOR = 1.25;
/** Mixte : part des salles taillées (3b §5.3, valeur fixe en 3b). */
export const MIXED_CARVED_RATIO = 0.35;

/** Génère un donjon ; fonction pure de `params` (normalisés ici : sans effet s'ils le sont déjà). */
export function generate(input: GenerationParams): Dungeon {
  if (input.seed === '') throw new Error('generate: seed vide');
  const params = normalizeParams(input);
  const root = new Rng(params.seed);
  const base = workAreaSide(params.roomCount, params.bigRooms, params.bigRoomSize);
  const planned = Math.round(params.loopRate * params.roomCount);
  const target = params.corridorCount === 'auto' ? null : params.corridorCount;

  if (params.symmetric) return finish(params, root, growBuildingAttempts(params, root), null);
  if (CAVE_MODES.has(params.roomShapes)) return finish(params, root, growCaveAttempts(params, root), null);

  let best: { draft: Draft; kinds: KindChooser } | null = null;
  for (let k = 0; k < ATTEMPTS; k++) {
    const side = Math.round(base * GROWTH_FACTOR ** k);
    const rng = root.fork(k === 0 ? 'layout' : `layout#${k + 1}`);
    const kinds = new KindChooser(rng.fork('kinds'), params, params.roomCount - 1 + planned, target, planned);
    const draft = growLayout(rng, params, side, kinds);
    if (!best || draft.rooms.length > best.draft.rooms.length) best = { draft, kinds };
    if (draft.rooms.length >= params.roomCount) break;
  }
  if (!best) throw new Error('unreachable');
  const { draft, kinds } = best;
  addLoops(root.fork('loops'), draft, planned, kinds);
  return finish(params, root, draft, target);
}

/**
 * Modes de grotte (3b §5) : le flux `caves` remplace `layout` ; mêmes tentatives, zone agrandie de 25 %
 * à chaque nouvelle tentative. Les boucles sont posées par la croissance des grottes elle-même.
 */
function growCaveAttempts(params: GenerationParams, root: Rng): Draft {
  const base = caveWorkAreaSide(params.roomCount, params.bigRooms, params.bigRoomSize);
  let best: Draft | null = null;
  for (let k = 0; k < ATTEMPTS; k++) {
    const side = Math.round(base * GROWTH_FACTOR ** k);
    const rng = root.fork(k === 0 ? 'caves' : `caves#${k + 1}`);
    const draft = params.roomShapes === 'cavern' ? growCavern(rng, params, side) : growCaves(rng, params, side, { carvedRatio: params.roomShapes === 'mixed' ? MIXED_CARVED_RATIO : 0 });
    if (!best || draft.rooms.length > best.rooms.length) best = draft;
    if (draft.rooms.length >= params.roomCount) break;
  }
  if (!best) throw new Error('unreachable');
  return best;
}

/**
 * Avertissements, finalisation et types de portes. `target` : nombre de couloirs visé (null : auto, ou
 * modes de grotte, où « Nombre de couloirs » est ignoré et `corridors-off` jamais émis).
 */
export function finish(params: GenerationParams, root: Rng, draft: Draft, target: number | null): Dungeon {
  const warnings: GenerationWarning[] = [];
  // Plan symétrique : les galeries ne comptent pas dans le nombre de salles (spec §5.1).
  // Pièces des colimaçons (multi-niveaux §6.1 bis) : hors du nombre de salles elles aussi.
  const placed = countRooms(draft);
  if (placed < params.roomCount) {
    warnings.push({ code: 'rooms-short', placed, requested: params.roomCount });
  }
  const corridors = draft.connections.filter((c) => c.kind === 'corridor').length;
  if (target !== null && Math.abs(corridors - target) > 1) {
    warnings.push({ code: 'corridors-off', actual: corridors, target });
  }
  // Salles rondes : salles taillées seulement (en Mixte, §5.3 ; jamais en Grottes ni en Caverne).
  // Plan symétrique : « Salles rondes » et « Grandes salles » sont ignorés (spec §4).
  if (!params.symmetric && params.roundRooms !== 'auto' && (!CAVE_MODES.has(params.roomShapes) || params.roomShapes === 'mixed')) {
    const rounds = draft.rooms.filter((r) => r.shape.kind === 'round' && !r.stairs).length;
    if (rounds < params.roundRooms) warnings.push({ code: 'round-short', placed: rounds, requested: params.roundRooms });
  }
  const bigs = draft.bigRooms?.length ?? 0;
  if (!params.symmetric && bigs < params.bigRooms) warnings.push({ code: 'big-short', placed: bigs, requested: params.bigRooms });
  const dungeon = finalize(draft, params, warnings);
  // Types de portes : après le plan, sur leur propre flux (changer un pourcentage ne déplace rien).
  const doorKinds = root.fork('doorKinds');
  dungeon.levels = dungeon.levels.map((lv) => {
    const { level, secretShort } = assignDoorKinds(lv, params.doorMix, doorKinds);
    if (secretShort) dungeon.warnings.push({ code: 'secret-short', ...secretShort });
    return level;
  });
  // Emplacements de passage (identifiants après toutes les portes), puis portes de passage sur leur flux.
  const caveMode = CAVE_MODES.has(params.roomShapes);
  const passages = root.fork('passages');
  dungeon.levels = dungeon.levels.map((lv) =>
    assignPassageDoors(addPassageSlots(lv, caveMode), params.passageDoors, params.doorMix, passages));
  return dungeon;
}

/** Empreinte hexadécimale du modèle sérialisé. */
export function hashDungeon(d: Dungeon): string {
  return hashString(JSON.stringify(d)).map((h) => h.toString(16).padStart(8, '0')).join('');
}
