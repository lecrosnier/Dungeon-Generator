import { t, type MessageKey } from '../../i18n';
import type { ThemeId } from '../ids';
import type { Theme } from '../types';
import { crypt } from './crypt';
import { dragon } from './dragon';
import { dwarf } from './dwarf';
import { sewer } from './sewer';

const THEMES: Record<ThemeId, Theme> = { crypt, dwarf, sewer, dragon };

export function getTheme(id: ThemeId): Theme {
  return THEMES[id];
}

/** Nom français d'une fonction de salle. */
export function functionName(theme: ThemeId, functionId: string): string {
  return t(`function.${theme}.${functionId}` as MessageKey);
}
