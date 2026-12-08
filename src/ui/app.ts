import type { GenerationParams } from '../core/model';
import { paramsFromQuery, paramsToQuery } from '../core/params';
import { GENERATOR_VERSION } from '../core/version';
import { generate } from '../gen/generate';
import { t, warningMessage } from '../i18n';
import { renderPreview } from '../render/svg/preview';

export interface View {
  params: GenerationParams;
  svg: string;
  messages: string[];
  query: string;
}

export function computeView(query: string, fallbackSeed: () => string): View {
  const { params: read, version } = paramsFromQuery(query);
  const params = read.seed === '' ? { ...read, seed: fallbackSeed() } : read;
  const dungeon = generate(params);
  const messages: string[] = [];
  if (version !== null && version !== GENERATOR_VERSION) messages.push(t('warning.version', { old: version }));
  for (const w of dungeon.warnings) messages.push(warningMessage(w));
  const level = dungeon.levels[0];
  return { params, svg: level ? renderPreview(level) : '', messages, query: paramsToQuery(params) };
}
