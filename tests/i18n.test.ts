import { expect, test } from 'vitest';
import { t, warningMessage } from '../src/i18n';
import { fr } from '../src/i18n/fr';

test('t remplace les variables', () => {
  expect(t('warning.roomsShort', { placed: 10, requested: 12 })).toBe('10 salles placées sur 12 demandées');
});
test('warningMessage couvre chaque code', () => {
  expect(warningMessage({ code: 'corridors-off', actual: 3, target: 6 })).toBe('3 couloirs au lieu des 6 visés');
  expect(warningMessage({ code: 'rooms-short', placed: 10, requested: 12 })).toBe('10 salles placées sur 12 demandées');
  expect(warningMessage({ code: 'round-short', placed: 2, requested: 5 })).toBe('5 salles rondes demandées, 2 posées');
});

test('clés de la section Rendu', () => {
  const keys = [
    'section.render', 'label.style', 'option.style.ink-woven', 'option.style.ink-chaotic', 'option.style.plain',
    'option.style.blueprint', 'label.rockTone', 'label.grid', 'option.grid.none', 'option.grid.square',
    'option.grid.hex', 'label.gridLine', 'option.gridLine.dots', 'option.gridLine.dashes',
  ] as const;
  for (const k of keys) expect(fr[k]).toBeTruthy();
  expect(t('option.style.blueprint')).toBe('Plan bleu');
});
