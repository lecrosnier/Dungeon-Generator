import type { Level } from '../core/model';
import type { Retouches } from '../core/retouches';
import { t } from '../i18n';
import { assignFunctions } from './assign';
import type { ThemeId } from './ids';
import { functionName, getTheme } from './themes';
import type { Theme } from './types';

/**
 * Nom de chaque salle : « Galerie » pour les galeries d'un plan symétrique, « Cour » pour la cour d'un U (§6 ter),
 * « Escalier » pour ses cages d'escalier
 * (avec ou sans thème), sinon le nom de sa fonction (tirage + retouches), absent sans thème. Calculé une fois par
 * export. `downRooms` : salles qui ouvrent sur un escalier descendant (`assignFunctions`).
 */
export function roomNames(
  level: Level,
  seed: string,
  theme: ThemeId | 'none',
  retouches: Retouches,
  downRooms?: readonly number[],
): ReadonlyMap<number, string> {
  const out = new Map<number, string>();
  for (const r of level.rooms) {
    if (r.gallery) out.set(r.id, t('room.gallery'));
    if (r.court) out.set(r.id, t('room.court'));
    if (r.stairs) out.set(r.id, t('room.stairs'));
  }
  if (theme === 'none') return out;
  const fns = assignFunctions(level, getTheme(theme), seed, retouches.functions, downRooms);
  for (const [id, fn] of fns) out.set(id, functionName(theme, fn));
  return out;
}

/**
 * Choix dans le menu de fonction (5a §8) : impose `functionId` à la salle, ou retire la retouche (`null`,
 * « Automatique »). Salle inconnue ou rien à changer ⇒ `r` lui-même.
 */
export function setFunction(r: Retouches, level: Level, roomId: number, functionId: string | null): Retouches {
  if (!level.rooms.some((x) => x.id === roomId)) return r;
  if ((r.functions.get(roomId) ?? null) === functionId) return r;
  const functions = new Map(r.functions);
  if (functionId === null) functions.delete(roomId);
  else functions.set(roomId, functionId);
  return { ...r, functions };
}

/** Contenu du menu de fonction d'une salle (5a §8). */
export interface FunctionMenu {
  /** « Salle 3 — Ossuaire » (fonction affichée). */
  title: string;
  /** « Automatique (Ossuaire) » (fonction tirée). */
  auto: string;
  drawn: string;
  shown: string;
  /** Vrai si une retouche impose la fonction : « Automatique » n'est alors pas coché. */
  forced: boolean;
  /** Fonctions du thème, sans doublon, dans l'ordre de la liste. */
  items: { id: string; label: string }[];
}

/**
 * Menu de fonction de la salle `roomId` ; `null` si la salle est inconnue ou n'a pas de fonction (galerie, escalier).
 * `downRooms` : salles qui ouvrent sur un escalier descendant (`assignFunctions`).
 */
export function functionMenu(
  level: Level,
  theme: Theme,
  seed: string,
  retouches: Retouches,
  roomId: number,
  downRooms?: readonly number[],
): FunctionMenu | null {
  const drawn = assignFunctions(level, theme, seed, new Map(), downRooms).get(roomId);
  if (drawn === undefined) return null;
  const forcedId = retouches.functions.get(roomId);
  const shown = forcedId ?? drawn;
  const name = (id: string) => functionName(theme.id, id);
  return {
    title: t('menu.function.title', { n: roomId, name: name(shown) }),
    auto: t('menu.function.auto', { name: name(drawn) }),
    drawn,
    shown,
    forced: forcedId !== undefined,
    items: [...new Set(theme.functions.map((f) => f.id))].map((id) => ({ id, label: name(id) })),
  };
}
