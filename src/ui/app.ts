import type { Dungeon, GenerationParams, GenerationWarning } from '../core/model';
import { planKey } from '../core/params';

export { planKey };
import { NO_RETOUCHES, retouchesFromQuery, retouchesToQuery, togglePillars, type Retouches } from '../core/retouches';
import { floorKey, levelName, type DungeonStack, type LevelSpec, type Stairway } from '../core/stack';
import { addLevel, generateStack, newDungeon, removeLevel, rerollLevel, updateLevel } from '../core/stackOps';
import { stackFromQuery, stackToQuery } from '../core/stackQuery';
import { GENERATOR_VERSION } from '../core/version';
import { functionMenu, type FunctionMenu } from '../decor/names';
import { t, warningMessage } from '../i18n';
import type { RenderOptions } from '../render/options';
import { getTheme } from '../decor/themes';
import { roomHasPillars } from '../render/parts/pillars';
import { downStairRooms, stairEnds, stairZoneRooms, type StairEnd } from '../render/parts/stairs';
import type { ExportContext } from '../export/pdf';
import { renderLevel } from '../render/svg';

/**
 * Vue de l'aperçu : la pile de niveaux (spec multi-niveaux §10) et le niveau sélectionné (`floor`, clé `lv` du lien,
 * absente pour le rez-de-chaussée). `params`, `render`, `dungeon`, `retouches` et `svg` sont ceux du niveau
 * sélectionné ; avec un seul niveau, tout est comme avant les multi-niveaux.
 */
export interface View {
  /** Pile du lien, retouches de chaque niveau normalisées (vidées quand le plan du niveau change). */
  stack: DungeonStack;
  /** Options de rendu communes (dessin, grille, roche, limites de zone) ; l'ambiance de chaque niveau est dans la pile. */
  common: RenderOptions;
  floor: number;
  /** Niveaux générés, du plus haut au plus bas (lecture seule : partagés par le cache de génération). */
  levels: Map<number, Dungeon>;
  params: GenerationParams;
  /** Rendu du niveau sélectionné : options communes et son ambiance. */
  render: RenderOptions;
  dungeon: Dungeon;
  /** Retouches du MJ valables pour ce plan (vidées quand le plan change). */
  retouches: Retouches;
  /** Retouches de chaque niveau (celles du niveau sélectionné comprises), pour les exports. */
  levelRetouches: ReadonlyMap<number, Retouches>;
  /** Escaliers respectés par la génération (`generateStack`). */
  stairways: readonly Stairway[];
  /** Identité du plan de chaque niveau (`generateStack`) : une vue suivante garde les retouches des niveaux inchangés. */
  planIdentities: ReadonlyMap<number, string>;
  /** Extrémités d'escaliers du niveau sélectionné. */
  stairs: StairEnd[];
  /** Salles qui ouvrent sur un escalier descendant : préférence de fonction (§6.2), comme le décor rendu. */
  downRooms: number[];
  svg: string;
  messages: string[];
  query: string;
}

const ambianceOf = (r: RenderOptions): LevelSpec['ambiance'] => ({ theme: r.theme, state: r.state, decor: r.decor, environment: r.environment });

/** Seed d'un niveau autre que le rez-de-chaussée : dérivée de celle du rez-de-chaussée (omise du lien). */
export const levelSeed = (groundSeed: string, floor: number): string => (floor === 0 ? groundSeed : `${groundSeed}-${floorKey(floor)}`);

/** Lien d'une pile, avec le niveau sélectionné (`lv`, absent pour le rez-de-chaussée). */
function linkOf(stack: DungeonStack, common: RenderOptions, floor: number): string {
  return `${stackToQuery(stack, common)}${floor !== 0 ? `&lv=${floor}` : ''}`;
}

/** Seed absente du lien : celle de `fallbackSeed` pour le rez-de-chaussée ; les seeds dérivées suivent. */
function withSeed(stack: DungeonStack, fallbackSeed: () => string): DungeonStack {
  const ground = stack.levels.find((l) => l.floor === 0)!;
  if (ground.params.seed !== '') return stack;
  const seed = fallbackSeed();
  return {
    ...stack,
    levels: stack.levels.map((l) =>
      l.floor === 0 ? { ...l, params: { ...l.params, seed } }
        : l.params.seed === levelSeed('', l.floor) ? { ...l, params: { ...l.params, seed: levelSeed(seed, l.floor) } } : l),
  };
}

/** Avertissements de génération ; avec plusieurs niveaux, préfixés du nom du niveau concerné (§10). */
export function warningLines(warnings: readonly { floor: number; warning: GenerationWarning }[], multi: boolean): string[] {
  return warnings.map(({ floor, warning }) =>
    multi ? t('warning.level', { level: levelName(floor), message: warningMessage(warning) }) : warningMessage(warning));
}

/**
 * Vue d'un lien. `previous` : la vue affichée dont ce lien est une modification (réglage, lieu, relance, retouche,
 * ajout ou retrait d'un niveau, autre niveau affiché). Sans `previous` (lien ouvert, état restauré par ◀), toutes les
 * retouches du lien sont lues. Avec, un niveau dont l'identité du plan (`planIdentities`) a changé perd ses retouches,
 * un niveau dont le lieu a changé perd ses fonctions (`fn`) ; un niveau absent de `previous` (ajouté) garde les siennes.
 */
export function computeView(query: string, fallbackSeed: () => string, previous?: View): View {
  const { stack: parsed, common, version } = stackFromQuery(query);
  const asked = Number(new URLSearchParams(query).get('lv') ?? '0');
  const linked = withSeed(parsed, fallbackSeed);
  const floor = linked.levels.some((l) => l.floor === asked) ? asked : 0;
  const gen = generateStack(linked);
  const messages: string[] = [];
  if (version !== null && version !== GENERATOR_VERSION) messages.push(t('warning.version', { old: version }));
  messages.push(...warningLines(gen.warnings, linked.levels.length > 1));

  // retouches de chaque niveau, relues sur son plan ; vidées si son plan (ou, pour les fonctions, son lieu) a changé
  const retouchesOf = new Map<number, Retouches>();
  const levels = linked.levels.map((spec): LevelSpec => {
    const level = gen.levels.get(spec.floor)!.levels[0];
    const theme = spec.ambiance.theme;
    const lastIdentity = previous?.planIdentities.get(spec.floor);
    const lastTheme = previous?.stack.levels.find((l) => l.floor === spec.floor)?.ambiance.theme;
    const keep = lastIdentity === undefined || lastIdentity === gen.planIdentities.get(spec.floor);
    const keepFn = lastTheme === undefined || lastTheme === theme;
    const fnTheme = keepFn && theme !== 'none' ? getTheme(theme) : undefined;
    const r = keep && level ? retouchesFromQuery(spec.retouchesQuery, level, roomHasPillars, fnTheme) : NO_RETOUCHES;
    retouchesOf.set(spec.floor, r);
    return { ...spec, retouchesQuery: retouchesToQuery(r) };
  });
  const stack: DungeonStack = { ...linked, levels };

  const spec = levels.find((l) => l.floor === floor)!;
  const dungeon = gen.levels.get(floor)!;
  const level = dungeon.levels[0];
  const render: RenderOptions = { ...common, ...spec.ambiance };
  const retouches = retouchesOf.get(floor)!;
  const stairs = stairEnds(stack, gen.stairways, floor);
  const downRooms = level ? downStairRooms(level, stairs) : [];
  // Aperçu : salles, portes et escaliers cliquables (les exports rendent sans `interactive`).
  const svg = level ? renderLevel(level, spec.params.seed, render, { retouches, interactive: true, stairs }) : '';
  return {
    stack,
    common,
    floor,
    levels: gen.levels,
    params: spec.params,
    render,
    dungeon,
    retouches,
    levelRetouches: retouchesOf,
    stairways: gen.stairways,
    planIdentities: gen.planIdentities,
    stairs,
    downRooms,
    svg,
    messages,
    query: linkOf(stack, common, floor),
  };
}

/** Lien qui affiche le niveau `floor` (onglet, clic sur un escalier). */
export function selectFloorQuery(view: View, floor: number): string {
  return linkOf(view.stack, view.common, floor);
}

/**
 * Réglages et rendu du panneau appliqués au niveau sélectionné (`updateLevel`) : son ambiance, et les options communes
 * pour tout le donjon. Les retouches suivent ; `computeView` les vide si le plan du niveau change.
 */
export function levelChangeQuery(view: View, params: GenerationParams, render: RenderOptions): string {
  return linkOf(updateLevel(view.stack, view.floor, params, ambianceOf(render)), render, view.floor);
}

/** Vue après un changement de réglages, ou `null` si le lien calculé est celui de la vue affichée (rien à recalculer). */
export function levelChangeView(view: View, params: GenerationParams, render: RenderOptions, fallbackSeed: () => string): View | { error: string } | null {
  const query = levelChangeQuery(view, params, render);
  return query === view.query ? null : tryComputeView(query, fallbackSeed, view);
}

/** Retouches du niveau sélectionné remplacées par `r` (même plan). */
export function retouchesChangeQuery(view: View, r: Retouches): string {
  const levels = view.stack.levels.map((l) => (l.floor === view.floor ? { ...l, retouchesQuery: retouchesToQuery(r) } : l));
  return linkOf({ ...view.stack, levels }, view.common, view.floor);
}

/** « Autre tirage » : nouvelle seed pour le niveau sélectionné seulement. */
export function rerollQuery(view: View, seed: string): string {
  return linkOf(rerollLevel(view.stack, view.floor, seed), view.common, view.floor);
}

/** « Nouveau donjon » : seed `seed` pour le rez-de-chaussée, seeds dérivées pour les autres, escaliers et contours refaits. */
export function newDungeonQuery(view: View, seed: string): string {
  return linkOf(newDungeon(view.stack, (f) => levelSeed(seed, f)), view.common, view.floor);
}

/** « + étage » / « + sous-sol » : nouveau niveau au bout de la pile (seed dérivée), affiché. */
export function addLevelQuery(view: View, direction: 'up' | 'down'): string {
  const ground = view.stack.levels.find((l) => l.floor === 0)!;
  const stack = addLevel(view.stack, direction, (f) => levelSeed(ground.params.seed, f));
  if (stack === view.stack) return view.query;
  const floor = direction === 'up' ? stack.levels[0]!.floor : stack.levels[stack.levels.length - 1]!.floor;
  return linkOf(stack, view.common, floor);
}

/** Croix d'un onglet : retire le niveau ; s'il était affiché, son voisin vers le rez-de-chaussée le remplace. */
export function removeLevelQuery(view: View, floor: number): string {
  const stack = removeLevel(view.stack, floor);
  const shown = view.floor === floor ? floor - Math.sign(floor) : view.floor;
  return linkOf(stack, view.common, stack.levels.some((l) => l.floor === shown) ? shown : 0);
}

/** Clic sur une salle : piliers ajoutés ou retirés ; jamais ajoutés dans une salle qui contient un escalier. */
export function togglePillarsAt(view: View, roomId: number): Retouches {
  const level = view.dungeon.levels[0];
  if (!level) return view.retouches;
  if (!view.retouches.pillars.includes(roomId) && stairZoneRooms(level, view.stairs).has(roomId)) return view.retouches;
  return togglePillars(view.retouches, level, roomId, roomHasPillars);
}

/** Menu de fonction d'une salle du niveau sélectionné, avec la même préférence d'escalier que le décor rendu. */
export function functionMenuAt(view: View, roomId: number): FunctionMenu | null {
  const level = view.dungeon.levels[0];
  const theme = view.render.theme;
  if (!level || theme === 'none') return null;
  return functionMenu(level, getTheme(theme), view.params.seed, view.retouches, roomId, view.downRooms);
}

/**
 * Donjon à exporter (spec multi-niveaux §11) : tous les niveaux de la vue, du plus haut au plus bas, avec leurs
 * réglages, leur rendu, leurs retouches et leurs escaliers. Chaque niveau généré a un plan (`finish` en produit
 * toujours un) : aucun n'est omis, même sans salle.
 */
export function exportContext(view: View): ExportContext {
  return {
    levels: view.stack.levels.map((spec) => ({
      floor: spec.floor,
      level: view.levels.get(spec.floor)!.levels[0]!,
      params: spec.params,
      render: { ...view.common, ...spec.ambiance },
      retouches: view.levelRetouches.get(spec.floor)!,
      stairs: stairEnds(view.stack, view.stairways, spec.floor),
    })),
  };
}

/** Seed vide (après trim) ⇒ une seed aléatoire ; sinon la valeur saisie telle quelle. */
export function resolveSeed(value: string, random: () => string): string {
  return value.trim() === '' ? random() : value;
}

/** Comme `computeView`, mais une erreur de génération devient un message français. */
export function tryComputeView(query: string, fallbackSeed: () => string, previous?: View): View | { error: string } {
  try {
    return computeView(query, fallbackSeed, previous);
  } catch (e) {
    return { error: t('error.generation', { message: e instanceof Error ? e.message : String(e) }) };
  }
}

/**
 * Vue de démarrage, comme un lien ouvert (sans vue précédente) : un lien qui fait échouer la génération donne un
 * donjon par défaut et un message, jamais un écran vide.
 */
export function startView(query: string, fallbackSeed: () => string): View {
  const first = tryComputeView(query, fallbackSeed);
  if (!('error' in first)) return first;
  const view = computeView('', fallbackSeed);
  return { ...view, messages: [t('message.linkInvalid', { message: first.error }), ...view.messages] };
}
