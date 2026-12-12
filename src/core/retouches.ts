import type { Door, DoorKind, Level, Room } from './model';
import { assignFunctions } from '../decor/assign';
import type { Theme } from '../decor/types';
import { shapeBounds } from './shapes';

/**
 * Retouches du MJ, par-dessus le plan généré (§6, §7.3) : salles à piliers et types de portes imposés.
 * Elles ne font pas partie de la génération : appliquées au rendu et à l'export seulement.
 */
export interface Retouches {
  /** Identifiants de salles à piliers, triés, sans doublon. */
  pillars: readonly number[];
  /** Type imposé par porte intérieure (identifiant ⇒ type). */
  doors: ReadonlyMap<number, DoorKind>;
  /** Fonction imposée par salle (identifiant de salle ⇒ identifiant de fonction du thème). */
  functions: ReadonlyMap<number, string>;
}

export const NO_RETOUCHES: Retouches = { pillars: [], doors: new Map(), functions: new Map() };

/** Ordre de rotation au clic : normale → verrouillée → secrète → herse → arche → normale. */
export const DOOR_CYCLE: readonly DoorKind[] = ['normal', 'locked', 'secret', 'portcullis', 'arch'];

/**
 * Cycle d'un emplacement de passage (3b §7.4) : aucune → normale → verrouillée → secrète → herse → barricade →
 * aucune. Jamais d'arche sur un passage (couloir taillé comme boyau).
 */
export const PASSAGE_CYCLE: readonly DoorKind[] = ['none', 'normal', 'locked', 'secret', 'portcullis', 'barricade'];

// `x` (aucune) et `b` (barricade) : emplacements de passage seulement (3b §7.4).
const LETTERS: Record<DoorKind, string> = { normal: 'n', locked: 'l', secret: 's', portcullis: 'p', arch: 'a', none: 'x', barricade: 'b' };
const BY_LETTER: ReadonlyMap<string, DoorKind> = new Map(
  (Object.entries(LETTERS) as [DoorKind, string][]).map(([k, l]) => [l, k]),
);

export function nextDoorKind(k: DoorKind): DoorKind {
  return DOOR_CYCLE[(DOOR_CYCLE.indexOf(k) + 1) % DOOR_CYCLE.length]!;
}

/** Cycle d'une porte : celui des passages pour un emplacement de passage, celui de 3a pour une porte de salle. */
function cycleOf(door: Door): readonly DoorKind[] {
  return door.passage ? PASSAGE_CYCLE : DOOR_CYCLE;
}

/** Type suivant au clic ; un type hors du cycle de la porte repart du début de ce cycle. */
export function nextKindFor(door: Door, k: DoorKind): DoorKind {
  const cycle = cycleOf(door);
  return cycle[(cycle.indexOf(k) + 1) % cycle.length]!;
}

/**
 * Porte retouchable au clic : porte intérieure, ou porte extérieure qui est un emplacement de passage (entrée
 * d'un mode de grotte, 3b §5.4) ; la porte extérieure d'un donjon taillé reste normale.
 */
export function isRetouchable(door: Door): boolean {
  return !door.outside || door.passage !== undefined;
}

/** Piliers possibles dès un rectangle englobant de 5×5 (préfiltre ; voir `PillarEligibility`). */
export function canHavePillars(room: Room): boolean {
  const { w, h } = shapeBounds(room.shape);
  return w >= 5 && h >= 5;
}

/**
 * Salle pouvant recevoir des piliers dans son niveau. Par défaut `canHavePillars` ; l'aperçu passe
 * `roomHasPillars` (src/render/parts/pillars.ts), vrai seulement si la disposition donne au moins un pilier.
 */
export type PillarEligibility = (room: Room, level: Level) => boolean;

/** `pil=3,7&dk=12:s,15:l` ; identifiants triés ; clé omise si vide ; chaîne vide sans retouche. */
export function retouchesToQuery(r: Retouches): string {
  const parts: string[] = [];
  if (r.pillars.length > 0) parts.push(`pil=${[...r.pillars].sort((a, b) => a - b).join(',')}`);
  if (r.doors.size > 0) {
    const ids = [...r.doors.keys()].sort((a, b) => a - b);
    parts.push(`dk=${ids.map((id) => `${id}:${LETTERS[r.doors.get(id)!]}`).join(',')}`);
  }
  if (r.functions.size > 0) {
    const ids = [...r.functions.keys()].sort((a, b) => a - b);
    parts.push(`fn=${ids.map((id) => `${id}.${r.functions.get(id)!}`).join(',')}`);
  }
  return parts.join('&');
}

/** Entier ≥ 0 écrit en chiffres seuls, sinon null. */
function parseId(s: string): number | null {
  return /^\d+$/.test(s) ? Number(s) : null;
}

/**
 * Retouches lues de la query, validées contre le niveau : sont ignorés sans erreur les identifiants inconnus
 * ou mal écrits (`fn` : salle inconnue, fonction hors du thème, ou aucun thème), les salles de moins de 5×5 ou non éligibles (`eligible`), la porte extérieure non retouchable
 * (`isRetouchable`), les lettres invalides et celles hors du cycle de la porte (`x`, `b` sur une porte de salle ;
 * `a` sur un passage). Une entrée égale au type généré est gardée telle quelle (comme en 3a). Doublons
 * fusionnés (pour une porte, la dernière lettre l'emporte).
 */
export function retouchesFromQuery(q: string, level: Level, eligible: PillarEligibility = canHavePillars, theme?: Theme): Retouches {
  const sp = new URLSearchParams(q);
  const rooms = new Map(level.rooms.map((r) => [r.id, r]));
  const pillars = new Set<number>();
  for (const s of (sp.get('pil') ?? '').split(',')) {
    const id = parseId(s);
    const room = id === null ? undefined : rooms.get(id);
    if (room && canHavePillars(room) && eligible(room, level)) pillars.add(room.id);
  }
  const doorsById = new Map(level.doors.map((d) => [d.id, d]));
  const doors = new Map<number, DoorKind>();
  for (const s of (sp.get('dk') ?? '').split(',')) {
    const m = /^(\d+):([a-z])$/.exec(s);
    if (!m) continue;
    const door = doorsById.get(Number(m[1]));
    const kind = BY_LETTER.get(m[2]!);
    if (!door || !isRetouchable(door) || !kind || !cycleOf(door).includes(kind)) continue;
    doors.set(door.id, kind);
  }
  const functions = new Map<number, string>();
  if (theme) {
    for (const s of (sp.get('fn') ?? '').split(',')) {
      const m = /^(\d+)\.([a-z][a-z-]*)$/.exec(s);
      if (!m || !rooms.has(Number(m[1])) || !theme.functions.some((f) => f.id === m[2])) continue;
      functions.set(Number(m[1]), m[2]!);
    }
  }
  if (pillars.size === 0 && doors.size === 0 && functions.size === 0) return NO_RETOUCHES;
  return { pillars: [...pillars].sort((a, b) => a - b), doors, functions };
}

/** Copie du niveau où les portes retouchées prennent leur type imposé (porte extérieure non retouchable intacte). */
export function applyDoorRetouches(level: Level, r: Retouches): Level {
  if (r.doors.size === 0) return level;
  return {
    ...level,
    doors: level.doors.map((d) => {
      const kind = isRetouchable(d) ? r.doors.get(d.id) : undefined;
      return kind === undefined || kind === d.kind ? d : { ...d, kind };
    }),
  };
}

/** Clic sur une salle (§6) : ajoute ou retire ses piliers ; salle inconnue ou non éligible ⇒ inchangé. */
export function togglePillars(r: Retouches, level: Level, roomId: number, eligible: PillarEligibility = canHavePillars): Retouches {
  const room = level.rooms.find((x) => x.id === roomId);
  if (!room || !canHavePillars(room) || !eligible(room, level)) return r;
  const pillars = r.pillars.includes(roomId)
    ? r.pillars.filter((id) => id !== roomId)
    : [...r.pillars, roomId].sort((a, b) => a - b);
  return { ...r, pillars };
}

/**
 * Clic sur une porte (§7.3, 3b §7.4) : type suivant dans son cycle (`nextKindFor`), depuis le type affiché.
 * Revenue au type généré (celui du plan, après les pourcentages), la porte perd sa retouche au lieu d'en garder
 * une redondante. Porte non retouchable (`isRetouchable`) ou inconnue ⇒ inchangé.
 */
export function cycleDoorRetouche(r: Retouches, level: Level, doorId: number): Retouches {
  const door = level.doors.find((d) => d.id === doorId);
  if (!door || !isRetouchable(door)) return r;
  const next = nextKindFor(door, r.doors.get(doorId) ?? door.kind);
  const doors = new Map(r.doors);
  if (next === door.kind) doors.delete(doorId);
  else doors.set(doorId, next);
  return { ...r, doors };
}

/**
 * Clic de fonction : passe à la fonction suivante de la liste du thème (ids uniques, dans l'ordre), depuis la
 * fonction affichée (retouche ou tirage). Après la dernière, ou en retombant sur la fonction tirée, la retouche
 * est retirée (« Automatique »). Salle inconnue ⇒ inchangé.
 */
export function cycleFunction(r: Retouches, level: Level, theme: Theme, seed: string, roomId: number): Retouches {
  if (!level.rooms.some((x) => x.id === roomId)) return r;
  const drawn = assignFunctions(level, theme, seed, new Map()).get(roomId);
  const shown = r.functions.get(roomId) ?? drawn;
  const ids = [...new Set(theme.functions.map((f) => f.id))];
  const next = ids[ids.indexOf(shown ?? '') + 1];
  const functions = new Map(r.functions);
  if (next === undefined || next === drawn) functions.delete(roomId);
  else functions.set(roomId, next);
  return { ...r, functions };
}
