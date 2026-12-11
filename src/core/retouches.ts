import type { DoorKind, Level, Room } from './model';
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
}

export const NO_RETOUCHES: Retouches = { pillars: [], doors: new Map() };

/** Ordre de rotation au clic : normale → verrouillée → secrète → herse → arche → normale. */
export const DOOR_CYCLE: readonly DoorKind[] = ['normal', 'locked', 'secret', 'portcullis', 'arch'];

// `x` (aucune) et `b` (barricade) : emplacements de passage (3b §7.4) ; lus seulement avec leur cycle.
const LETTERS: Record<DoorKind, string> = { normal: 'n', locked: 'l', secret: 's', portcullis: 'p', arch: 'a', none: 'x', barricade: 'b' };
const BY_LETTER: ReadonlyMap<string, DoorKind> = new Map(DOOR_CYCLE.map((k) => [LETTERS[k], k]));

export function nextDoorKind(k: DoorKind): DoorKind {
  return DOOR_CYCLE[(DOOR_CYCLE.indexOf(k) + 1) % DOOR_CYCLE.length]!;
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
  return parts.join('&');
}

/** Entier ≥ 0 écrit en chiffres seuls, sinon null. */
function parseId(s: string): number | null {
  return /^\d+$/.test(s) ? Number(s) : null;
}

/**
 * Retouches lues de la query, validées contre le niveau : sont ignorés sans erreur les identifiants inconnus
 * ou mal écrits, les salles de moins de 5×5 ou non éligibles (`eligible`), la porte extérieure et les lettres invalides. Doublons
 * fusionnés (pour une porte, la dernière lettre l'emporte).
 */
export function retouchesFromQuery(q: string, level: Level, eligible: PillarEligibility = canHavePillars): Retouches {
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
    if (!door || door.outside || !kind) continue;
    doors.set(door.id, kind);
  }
  if (pillars.size === 0 && doors.size === 0) return NO_RETOUCHES;
  return { pillars: [...pillars].sort((a, b) => a - b), doors };
}

/** Copie du niveau où les portes retouchées prennent leur type imposé (la porte extérieure reste telle quelle). */
export function applyDoorRetouches(level: Level, r: Retouches): Level {
  if (r.doors.size === 0) return level;
  return {
    ...level,
    doors: level.doors.map((d) => {
      const kind = d.outside ? undefined : r.doors.get(d.id);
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
  return { pillars, doors: r.doors };
}

/**
 * Clic sur une porte intérieure (§7.3) : type suivant dans le cycle, depuis le type affiché. Revenue au type
 * généré (celui du plan, après les pourcentages), la porte perd sa retouche au lieu d'en garder une redondante.
 * Porte extérieure ou inconnue ⇒ inchangé.
 */
export function cycleDoorRetouche(r: Retouches, level: Level, doorId: number): Retouches {
  const door = level.doors.find((d) => d.id === doorId);
  if (!door || door.outside) return r;
  const next = nextDoorKind(r.doors.get(doorId) ?? door.kind);
  const doors = new Map(r.doors);
  if (next === door.kind) doors.delete(doorId);
  else doors.set(doorId, next);
  return { pillars: r.pillars, doors };
}
