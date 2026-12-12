import type { Level } from '../core/model';
import type { Retouches } from '../core/retouches';
import { assignFunctions } from './assign';
import type { ThemeId } from './ids';
import { functionName, getTheme } from './themes';
import type { Theme } from './types';

/** Nom de la fonction de chaque salle (tirage + retouches) ; vide sans thème. Calculé une fois par export. */
export function roomNames(
  level: Level,
  seed: string,
  theme: ThemeId | 'none',
  retouches: Retouches,
): ReadonlyMap<number, string> {
  const out = new Map<number, string>();
  if (theme === 'none') return out;
  const fns = assignFunctions(level, getTheme(theme), seed, retouches.functions);
  for (const [id, fn] of fns) out.set(id, functionName(theme, fn));
  return out;
}

/**
 * Clic de fonction : parcourt chaque fonction du thème (ids uniques) une fois, dans la liste tournée autour de
 * la fonction tirée (les suivantes, puis les précédentes), puis revient à « Automatique » (retouche retirée). Salle inconnue ⇒ inchangé.
 */
export function cycleFunction(r: Retouches, level: Level, theme: Theme, seed: string, roomId: number): Retouches {
  if (!level.rooms.some((x) => x.id === roomId)) return r;
  const drawn = assignFunctions(level, theme, seed, new Map()).get(roomId);
  const shown = r.functions.get(roomId) ?? drawn;
  const ids = [...new Set(theme.functions.map((f) => f.id))];
  const i = ids.indexOf(drawn ?? '');
  const order = [...ids.slice(i + 1), ...ids.slice(0, Math.max(i, 0))];
  const next = shown === drawn ? order[0] : order[order.indexOf(shown!) + 1];
  const functions = new Map(r.functions);
  if (next === undefined) functions.delete(roomId);
  else functions.set(roomId, next);
  return { ...r, functions };
}
