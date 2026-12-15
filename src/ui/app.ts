import { CAVE_MODES, type Dungeon, type GenerationParams } from '../core/model';
import { paramsFromQuery, paramsToQuery } from '../core/params';
import { NO_RETOUCHES, retouchesFromQuery, retouchesToQuery, type Retouches } from '../core/retouches';
import { GENERATOR_VERSION } from '../core/version';
import { generate } from '../gen/generate';
import { t, warningMessage } from '../i18n';
import { renderFromQuery, renderToQuery, type RenderOptions } from '../render/options';
import { getTheme } from '../decor/themes';
import { roomHasPillars } from '../render/parts/pillars';
import { renderLevel } from '../render/svg';

export interface View {
  params: GenerationParams;
  render: RenderOptions;
  dungeon: Dungeon;
  /** Retouches du MJ valables pour ce plan (vidées quand le plan change). */
  retouches: Retouches;
  svg: string;
  messages: string[];
  query: string;
}

// Dernier plan généré : changer seulement les options de rendu ne relance pas `generate`.
let last: { key: string; dungeon: Dungeon } | null = null;

function generateCached(params: GenerationParams): Dungeon {
  const key = paramsToQuery(params);
  if (last?.key !== key) last = { key, dungeon: generate(params) };
  return last.dungeon;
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

// Clé du plan de l'appel précédent : null au premier appel (lien ouvert), dont les retouches sont lues.
let lastPlanKey: string | null = null;
// Thème de l'appel précédent : changer de thème efface les fonctions (`fn`), pas les piliers ni les portes.
let lastTheme: string | null = null;

export function computeView(query: string, fallbackSeed: () => string, opts?: { fresh?: boolean }): View {
  if (opts?.fresh) {
    lastPlanKey = null;
    lastTheme = null;
  }
  const { params: read, version } = paramsFromQuery(query);
  const render = renderFromQuery(query);
  const params = read.seed === '' ? { ...read, seed: fallbackSeed() } : read;
  const dungeon = generateCached(params);
  const messages: string[] = [];
  if (version !== null && version !== GENERATOR_VERSION) messages.push(t('warning.version', { old: version }));
  for (const w of dungeon.warnings) messages.push(warningMessage(w));
  const level = dungeon.levels[0];
  const key = planKey(params);
  const keep = lastPlanKey === null || lastPlanKey === key;
  const keepFn = lastTheme === null || lastTheme === render.theme;
  const theme = keepFn && render.theme !== 'none' ? getTheme(render.theme) : undefined;
  const retouches = keep && level ? retouchesFromQuery(query, level, roomHasPillars, theme) : NO_RETOUCHES;
  const rq = retouchesToQuery(retouches);
  // Aperçu : salles et portes cliquables (les exports rendent sans `interactive`).
  const svg = level ? renderLevel(level, params.seed, render, { retouches, interactive: true }) : '';
  // Après le rendu seulement : un rendu en échec laisse l'aperçu (et ses retouches) sur le plan précédent.
  lastPlanKey = key;
  lastTheme = render.theme;
  return {
    params,
    render,
    dungeon,
    retouches,
    svg,
    messages,
    query: `${paramsToQuery(params)}&${renderToQuery(render)}${rq ? `&${rq}` : ''}`,
  };
}

/** Seed vide (après trim) ⇒ une seed aléatoire ; sinon la valeur saisie telle quelle. */
export function resolveSeed(value: string, random: () => string): string {
  return value.trim() === '' ? random() : value;
}

/** Comme `computeView`, mais une erreur de génération devient un message français. */
export function tryComputeView(query: string, fallbackSeed: () => string, opts?: { fresh?: boolean }): View | { error: string } {
  try {
    return computeView(query, fallbackSeed, opts);
  } catch (e) {
    return { error: t('error.generation', { message: e instanceof Error ? e.message : String(e) }) };
  }
}
