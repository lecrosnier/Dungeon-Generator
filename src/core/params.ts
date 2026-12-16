import { CAVE_MODES, type DoorMix, type EntrancePosition, type Footprint, type GenerationParams } from './model';
import { GENERATOR_VERSION } from './version';

export const DEFAULT_PARAMS: Omit<GenerationParams, 'seed'> = {
  roomCount: 12,
  connectionPreference: 'corridor',
  corridorCount: 'auto',
  entrance: 'edge-s',
  loopRate: 0.15,
  roomShapes: 'rect',
  roundRooms: 'auto',
  doorMix: { locked: 0, secret: 0, portcullis: 0, arch: 0 },
  passageDoors: 0,
  bigRooms: 0,
  bigRoomSize: 'large',
  symmetric: false,
  footprint: 'auto',
};

const FOOTPRINTS: readonly Footprint[] = ['auto', 'rect', 't', 'cross', 'u'];
/** Clés d'URL de l'emprise (`croix` pour `cross`). */
const FOOTPRINT_KEYS: Record<Footprint, string> = { auto: 'auto', rect: 'rect', t: 't', cross: 'croix', u: 'u' };

const ROOM_SHAPES: readonly GenerationParams['roomShapes'][] = ['rect', 'varied', 'caves', 'cavern', 'mixed'];
const ENTRANCES: readonly EntrancePosition[] = ['edge-n', 'edge-s', 'edge-e', 'edge-w', 'edge-any', 'center'];
const ROOM_COUNT_RANGE = [2, 60] as const;
const LOOP_RATE_RANGE = [0, 0.5] as const;
const PASSAGE_DOORS_RANGE = [0, 100] as const;
const BIG_ROOMS_RANGE = [0, 3] as const;
const BIG_SIZE_KEYS = { large: 'l', xlarge: 'xl' } as const;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

const DOOR_KINDS = ['locked', 'secret', 'portcullis', 'arch'] as const;

/**
 * Pourcentages de types de portes : entiers 0–100 (arrondis ; non numérique ou négatif ⇒ 0) ; si la somme
 * dépasse 100, chaque valeur est réduite proportionnellement (arrondi vers le bas), d'où une somme ≤ 100.
 */
export function normalizeDoorMix(m: Partial<DoorMix> | undefined): DoorMix {
  const v = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? clamp(Math.round(n), 0, 100) : 0);
  const out: DoorMix = { locked: v(m?.locked), secret: v(m?.secret), portcullis: v(m?.portcullis), arch: v(m?.arch) };
  const sum = DOOR_KINDS.reduce((s, k) => s + out[k], 0);
  if (sum > 100) for (const k of DOOR_KINDS) out[k] = Math.floor((out[k] * 100) / sum);
  return out;
}

/** Entier arrondi et borné ; non numérique ⇒ défaut. */
const boundedInt = (n: unknown, [lo, hi]: readonly [number, number], fallback: number): number =>
  typeof n === 'number' && Number.isFinite(n) ? clamp(Math.round(n), lo, hi) : fallback;

export function normalizeParams(p: Partial<GenerationParams>): GenerationParams {
  const roomCount =
    typeof p.roomCount === 'number' && Number.isFinite(p.roomCount)
      ? clamp(Math.round(p.roomCount), ROOM_COUNT_RANGE[0], ROOM_COUNT_RANGE[1])
      : DEFAULT_PARAMS.roomCount;
  const loopRate =
    typeof p.loopRate === 'number' && Number.isFinite(p.loopRate)
      ? Math.round(clamp(p.loopRate, LOOP_RATE_RANGE[0], LOOP_RATE_RANGE[1]) * 100) / 100
      : DEFAULT_PARAMS.loopRate;
  const corridorCount =
    typeof p.corridorCount === 'number' && Number.isInteger(p.corridorCount) && p.corridorCount >= 0
      ? p.corridorCount
      : 'auto';
  // Comme le nombre de couloirs : entier ≥ 0, non borné par le nombre de salles (le maximum de 0 à
  // nombre de salles est celui du contrôle d'interface) ; au-delà, la génération avertit (round-short).
  const roundRooms =
    typeof p.roundRooms === 'number' && Number.isInteger(p.roundRooms) && p.roundRooms >= 0 ? p.roundRooms : 'auto';
  const roomShapes = ROOM_SHAPES.find((s) => s === p.roomShapes) ?? DEFAULT_PARAMS.roomShapes;
  return {
    seed: typeof p.seed === 'string' ? p.seed : '',
    roomCount,
    connectionPreference: p.connectionPreference === 'direct' ? 'direct' : 'corridor',
    corridorCount,
    entrance: ENTRANCES.find((e) => e === p.entrance) ?? DEFAULT_PARAMS.entrance,
    loopRate,
    roomShapes,
    roundRooms,
    doorMix: normalizeDoorMix(p.doorMix),
    passageDoors: boundedInt(p.passageDoors, PASSAGE_DOORS_RANGE, DEFAULT_PARAMS.passageDoors),
    bigRooms: boundedInt(p.bigRooms, BIG_ROOMS_RANGE, DEFAULT_PARAMS.bigRooms),
    bigRoomSize: p.bigRoomSize === 'xlarge' ? 'xlarge' : 'large',
    symmetric: p.symmetric === true && !CAVE_MODES.has(roomShapes),
    footprint: FOOTPRINTS.find((f) => f === p.footprint) ?? DEFAULT_PARAMS.footprint,
  };
}

/** Maximum du contrôle d'interface uniquement ; la génération n'est pas bornée par cette valeur. */
export function maxCorridors(p: GenerationParams): number {
  return p.roomCount - 1 + Math.round(p.loopRate * p.roomCount);
}

export function paramsToQuery(p: GenerationParams): string {
  const q = new URLSearchParams();
  q.set('seed', p.seed);
  q.set('rooms', String(p.roomCount));
  q.set('pref', p.connectionPreference);
  q.set('corr', String(p.corridorCount));
  q.set('entry', p.entrance);
  q.set('loops', String(p.loopRate));
  q.set('shapes', p.roomShapes);
  q.set('round', String(p.roundRooms));
  q.set('dl', String(p.doorMix.locked));
  q.set('ds', String(p.doorMix.secret));
  q.set('dp', String(p.doorMix.portcullis));
  q.set('da', String(p.doorMix.arch));
  // Clés de 3b omises à leur valeur par défaut : les liens des modes existants restent ceux de 3a.
  if (p.passageDoors !== DEFAULT_PARAMS.passageDoors) q.set('pd', String(p.passageDoors));
  if (p.bigRooms !== DEFAULT_PARAMS.bigRooms) q.set('big', String(p.bigRooms));
  if (p.bigRoomSize !== DEFAULT_PARAMS.bigRoomSize) q.set('bigs', BIG_SIZE_KEYS[p.bigRoomSize]);
  if (p.symmetric) q.set('sym', '1');
  if (p.footprint !== DEFAULT_PARAMS.footprint) q.set('emp', FOOTPRINT_KEYS[p.footprint]);
  q.set('v', String(GENERATOR_VERSION));
  return q.toString();
}

/** Nombre décimal strict (chaîne vide ou non numérique ⇒ undefined). */
function parseNumber(s: string | null): number | undefined {
  if (s === null || s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

export function paramsFromQuery(q: string): { params: GenerationParams; version: number | null } {
  const sp = new URLSearchParams(q);
  const corr = sp.get('corr');
  const round = sp.get('round');
  const v = parseNumber(sp.get('v'));
  const partial: Partial<GenerationParams> = {
    seed: sp.get('seed') ?? '',
    roomCount: parseNumber(sp.get('rooms')),
    connectionPreference: sp.get('pref') === 'direct' ? 'direct' : 'corridor',
    corridorCount: corr === 'auto' || corr === null ? 'auto' : parseNumber(corr),
    entrance: sp.get('entry') as EntrancePosition,
    loopRate: parseNumber(sp.get('loops')),
    roomShapes: sp.get('shapes') as GenerationParams['roomShapes'],
    roundRooms: round === 'auto' || round === null ? 'auto' : parseNumber(round),
    doorMix: {
      locked: parseNumber(sp.get('dl')) ?? 0,
      secret: parseNumber(sp.get('ds')) ?? 0,
      portcullis: parseNumber(sp.get('dp')) ?? 0,
      arch: parseNumber(sp.get('da')) ?? 0,
    },
    passageDoors: parseNumber(sp.get('pd')),
    bigRooms: parseNumber(sp.get('big')),
    bigRoomSize: sp.get('bigs') === BIG_SIZE_KEYS.xlarge ? 'xlarge' : 'large',
    symmetric: sp.get('sym') === '1',
    footprint: FOOTPRINTS.find((f) => FOOTPRINT_KEYS[f] === sp.get('emp')),
  };
  return { params: normalizeParams(partial), version: v !== undefined && Number.isInteger(v) ? v : null };
}

/**
 * Clé du plan : réglages de génération sans les pourcentages de portes ni la part de portes de passage (`pd`, qui
 * ne change pas le tracé ; 3b §8), Salles rondes 0 confondu avec Auto en Rectangulaires. Formes (`shapes`) et
 * grandes salles (`big`, `bigs` si big > 0) en font partie. Les retouches restent valables tant qu'elle ne change pas
 * (style, grille, limites de zone ou pourcentages de portes changés ⇒ conservées ; §6, §7.3).
 */
export function planKey(params: GenerationParams): string {
  const q = new URLSearchParams(paramsToQuery(params));
  for (const k of ['dl', 'ds', 'dp', 'da', 'pd']) q.delete(k);
  // En Rectangulaires, 0 salle ronde imposée donne exactement le plan d'Auto (aucune ronde) : même clé.
  // Réglages sans effet sur le plan : taille des grandes salles à 0 grande salle ; en grottes, connexion préférée et
  // nombre de couloirs (toujours ignorés), et Salles rondes en Grottes et Caverne (gardé en Mixte).
  if (params.bigRooms === 0) q.delete('bigs');
  if (CAVE_MODES.has(params.roomShapes)) for (const k of ['pref', 'corr']) q.delete(k);
  if (params.roomShapes === 'caves' || params.roomShapes === 'cavern') q.delete('round');
  if (params.roomShapes === 'rect' && params.roundRooms === 0) q.set('round', 'auto');
  return q.toString();
}
