import type { GenerationWarning } from '../core/model';
import { fr } from './fr';

export type MessageKey = keyof typeof fr;

// Un seul dictionnaire actif ; un futur setLocale remplacera cette référence.
const dictionary: Record<MessageKey, string> = fr;

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const template = dictionary[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export function warningMessage(w: GenerationWarning): string {
  switch (w.code) {
    case 'rooms-short':
      return t('warning.roomsShort', { placed: w.placed, requested: w.requested });
    case 'corridors-off':
      return t('warning.corridorsOff', { actual: w.actual, target: w.target });
    case 'round-short':
      return t('warning.roundShort', { placed: w.placed, requested: w.requested });
    case 'secret-short':
      return t('warning.secretShort', { placed: w.placed, requested: w.requested });
    case 'big-short':
      return t('warning.bigShort', { placed: w.placed, requested: w.requested });
    case 'stair-fallback':
      return t('warning.stairFallback');
  }
}
