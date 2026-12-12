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
