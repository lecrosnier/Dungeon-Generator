import type { GenerationParams } from '../core/model';
import { paramsFromQuery, paramsToQuery } from '../core/params';
import { GENERATOR_VERSION } from '../core/version';
import { generate } from '../gen/generate';
import { t, warningMessage } from '../i18n';
import { renderFromQuery, renderToQuery, type RenderOptions } from '../render/options';
import { renderPreview } from '../render/svg/preview';

export interface View {
  params: GenerationParams;
  render: RenderOptions;
  svg: string;
  messages: string[];
  query: string;
}

export function computeView(query: string, fallbackSeed: () => string): View {
  const { params: read, version } = paramsFromQuery(query);
  const render = renderFromQuery(query);
  const params = read.seed === '' ? { ...read, seed: fallbackSeed() } : read;
  const dungeon = generate(params);
  const messages: string[] = [];
  if (version !== null && version !== GENERATOR_VERSION) messages.push(t('warning.version', { old: version }));
  for (const w of dungeon.warnings) messages.push(warningMessage(w));
  const level = dungeon.levels[0];
  return {
    params,
    render,
    svg: level ? renderPreview(level) : '',
    messages,
    query: `${paramsToQuery(params)}&${renderToQuery(render)}`,
  };
}

/** Seed vide (après trim) ⇒ une seed aléatoire ; sinon la valeur saisie telle quelle. */
export function resolveSeed(value: string, random: () => string): string {
  return value.trim() === '' ? random() : value;
}

/** Comme `computeView`, mais une erreur de génération devient un message français. */
export function tryComputeView(query: string, fallbackSeed: () => string): View | { error: string } {
  try {
    return computeView(query, fallbackSeed);
  } catch (e) {
    return { error: t('error.generation', { message: e instanceof Error ? e.message : String(e) }) };
  }
}
