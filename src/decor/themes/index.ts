import { t, type MessageKey } from '../../i18n';
import type { ThemeId } from '../ids';
import type { Theme } from '../types';
import { castle } from './castle';
import { cave } from './cave';
import { crypt } from './crypt';
import { dragon } from './dragon';
import { dwarf } from './dwarf';
import { elven } from './elven';
import { flotilla } from './flotilla';
import { goblin } from './goblin';
import { mine } from './mine';
import { sewer } from './sewer';
import { temple } from './temple';
import { wizard } from './wizard';

const THEMES: Record<ThemeId, Theme> = { castle, crypt, sewer, cave, temple, dwarf, goblin, dragon, wizard, mine, elven, flotilla };

export function getTheme(id: ThemeId): Theme {
  return THEMES[id];
}

/** Nom français d'une fonction de salle. */
export function functionName(theme: ThemeId, functionId: string): string {
  return t(`function.${theme}.${functionId}` as MessageKey);
}
