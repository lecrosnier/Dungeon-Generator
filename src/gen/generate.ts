import type { Dungeon, GenerationParams, GenerationWarning } from '../core/model';
import { hashString, Rng } from '../core/rng';
import { KindChooser } from './connectionKind';
import { finalize } from './finalize';
import { growLayout, workAreaSide, type Draft } from './layout';
import { addLoops } from './loops';

/** Tentatives de croissance : la zone est agrandie de 25 % à chaque nouvelle tentative (§5.5, étape 3). */
const ATTEMPTS = 4;
const GROWTH_FACTOR = 1.25;

/** Génère un donjon ; fonction pure de `params` (supposés normalisés). */
export function generate(params: GenerationParams): Dungeon {
  if (params.seed === '') throw new Error('generate: seed vide');
  const root = new Rng(params.seed);
  const base = workAreaSide(params.roomCount);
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
  return finalize(draft, params, warnings);
}

/** Empreinte hexadécimale du modèle sérialisé. */
export function hashDungeon(d: Dungeon): string {
  return hashString(JSON.stringify(d)).map((h) => h.toString(16).padStart(8, '0')).join('');
}
