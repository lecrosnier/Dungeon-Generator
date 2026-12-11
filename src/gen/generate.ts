import type { Dungeon, GenerationParams, GenerationWarning } from '../core/model';
import { normalizeParams } from '../core/params';
import { hashString, Rng } from '../core/rng';
import { KindChooser } from './connectionKind';
import { assignDoorKinds } from './doorKinds';
import { finalize } from './finalize';
import { growLayout, workAreaSide, type Draft } from './layout';
import { addLoops } from './loops';

/** Tentatives de croissance : la zone est agrandie de 25 % à chaque nouvelle tentative (§5.5, étape 3). */
const ATTEMPTS = 4;
const GROWTH_FACTOR = 1.25;

/** Génère un donjon ; fonction pure de `params` (normalisés ici : sans effet s'ils le sont déjà). */
export function generate(input: GenerationParams): Dungeon {
  if (input.seed === '') throw new Error('generate: seed vide');
  const params = normalizeParams(input);
  const root = new Rng(params.seed);
  const base = workAreaSide(params.roomCount, params.bigRooms, params.bigRoomSize);
  const planned = Math.round(params.loopRate * params.roomCount);
  const target = params.corridorCount === 'auto' ? null : params.corridorCount;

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

  const warnings: GenerationWarning[] = [];
  if (draft.rooms.length < params.roomCount) {
    warnings.push({ code: 'rooms-short', placed: draft.rooms.length, requested: params.roomCount });
  }
  const corridors = draft.connections.filter((c) => c.kind === 'corridor').length;
  if (target !== null && Math.abs(corridors - target) > 1) {
    warnings.push({ code: 'corridors-off', actual: corridors, target });
  }
  if (params.roundRooms !== 'auto') {
    const rounds = draft.rooms.filter((r) => r.shape.kind === 'round').length;
    if (rounds < params.roundRooms) warnings.push({ code: 'round-short', placed: rounds, requested: params.roundRooms });
  }
  const bigs = draft.bigRooms?.length ?? 0;
  if (bigs < params.bigRooms) warnings.push({ code: 'big-short', placed: bigs, requested: params.bigRooms });
  const dungeon = finalize(draft, params, warnings);
  // Types de portes : après le plan, sur leur propre flux (changer un pourcentage ne déplace rien).
  const doorKinds = root.fork('doorKinds');
  dungeon.levels = dungeon.levels.map((lv) => {
    const { level, secretShort } = assignDoorKinds(lv, params.doorMix, doorKinds);
    if (secretShort) dungeon.warnings.push({ code: 'secret-short', ...secretShort });
    return level;
  });
  return dungeon;
}

/** Empreinte hexadécimale du modèle sérialisé. */
export function hashDungeon(d: Dungeon): string {
  return hashString(JSON.stringify(d)).map((h) => h.toString(16).padStart(8, '0')).join('');
}
