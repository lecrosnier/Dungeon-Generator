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
  expect(warningMessage({ code: 'big-short', placed: 1, requested: 3 })).toBe('3 grandes salles demandées, 1 posées');
});

test('clés de la section Rendu', () => {
  const keys = [
    'label.style', 'option.style.ink-woven', 'option.style.ink-chaotic', 'option.style.plain',
    'option.style.blueprint', 'label.rockTone', 'label.grid', 'option.grid.none', 'option.grid.square',
    'option.grid.hex', 'label.gridLine', 'option.gridLine.dots', 'option.gridLine.dashes',
  ] as const;
  for (const k of keys) expect(fr[k]).toBeTruthy();
  expect(t('option.style.blueprint')).toBe('Plan bleu');
});

test('clés des formes, des portes et des retouches au clic', () => {
  const keys = [
    'label.roomShapes', 'option.roomShapes.rect', 'option.roomShapes.varied', 'label.roundRooms', 'section.doors',
    'label.doorMix.locked', 'label.doorMix.secret', 'label.doorMix.portcullis', 'label.doorMix.arch',
    'tooltip.addPillars', 'tooltip.removePillars', 'tooltip.roomTooSmall', 'tooltip.door',
    'doorKind.normal', 'doorKind.locked', 'doorKind.secret', 'doorKind.portcullis', 'doorKind.arch', 'help.preview',
  ] as const;
  for (const k of keys) expect(fr[k]).toBeTruthy();
  expect(t('tooltip.door', { kind: t('doorKind.secret') })).toContain('secrète');
  expect(t('option.roomShapes.varied')).toBe('Variées');
});

test('clés i18n présentes : grottes, portes de passage, grandes salles, limites de zone', () => {
  expect(t('option.roomShapes.caves')).toBe('Grottes');
  expect(t('option.roomShapes.cavern')).toBe('Caverne');
  expect(t('option.roomShapes.mixed')).toBe('Mixte');
  expect(t('label.passageDoors')).toBe('Portes de passage');
  expect(t('label.bigRooms')).toBe('Grandes salles');
  expect(t('option.bigRoomSize.large')).toBe('Grande');
  expect(t('option.bigRoomSize.xlarge')).toBe('Très grande');
  expect(t('tooltip.addDoor')).toBe('Ajouter une porte');
  expect(t('tooltip.door', { kind: t('doorKind.barricade') })).toBe('Porte : barricade');
  expect(fr['doorKind.none']).toBeTruthy();
  expect(t('help.preview')).toBe('Cliquez une salle pour ajouter des piliers, son numéro pour choisir sa fonction dans la liste, une porte ou un passage pour changer son type.');
  expect(t('menu.function.title', { n: 3, name: 'Ossuaire' })).toBe('Salle 3 — Ossuaire');
  expect(t('menu.function.auto', { name: 'Ossuaire' })).toBe('Automatique (Ossuaire)');
  expect(t('label.zoneBounds')).toBe('Limites de zone');
  expect(t('option.zoneBounds.discreet')).toBe('Discrètes');
  expect(t('option.zoneBounds.marked')).toBe('Marquées');
});

test('clés du bloc du haut et des volets (refonte UI §6, §7)', () => {
  expect(t('label.theme')).toBe('Lieu');
  expect(t('button.reroll')).toBe('⟲ Autre tirage');
  expect(t('button.back')).toBe('◀');
  expect(t('button.backTitle')).toBe('Tirage précédent');
  expect(t('button.editSeed')).toBe('modifier');
  expect(t('section.plan')).toBe('Plan');
  expect(t('section.doors')).toBe('Portes');
  expect(t('section.export')).toBe('Export');
  expect('button.randomSeed' in fr).toBe(false);
});
