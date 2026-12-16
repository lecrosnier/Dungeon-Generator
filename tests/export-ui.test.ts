import { expect, test } from 'vitest';
import { t } from '../src/i18n';
import { fr } from '../src/i18n/fr';
import { CanvasTooLargeError, ImageLoadError } from '../src/export/png';
import {
  DEFAULT_EXPORT, exportErrorMessage, normalizeExport, numberField, visibleExportFields,
} from '../src/ui/exportSettings';

test('options visibles selon le type d\'export', () => {
  expect(visibleExportFields('plan-mj')).toEqual(['paper']);
  expect(visibleExportFields('grand-format')).toEqual(['paper', 'cellMm']);
  expect(visibleExportFields('salles')).toEqual(['paper', 'cellMm', 'maskRooms']);
  expect(visibleExportFields('vtt')).toEqual(['pxPerCell', 'pngGrid']);
  expect(visibleExportFields('plan')).toEqual([]);
});

test('valeurs par défaut de l\'export', () => {
  expect(DEFAULT_EXPORT).toEqual({ kind: 'plan-mj', paper: 'a4', cellMm: 25.4, maskRooms: true, pxPerCell: 100, pngGrid: false });
});

test('normalizeExport applique défauts et bornes', () => {
  expect(normalizeExport({})).toEqual(DEFAULT_EXPORT);
  expect(normalizeExport({ cellMm: 5 }).cellMm).toBe(10);
  expect(normalizeExport({ cellMm: 99 }).cellMm).toBe(40);
  expect(normalizeExport({ cellMm: NaN }).cellMm).toBe(25.4);
  expect(normalizeExport({ pxPerCell: 5 }).pxPerCell).toBe(20);
  expect(normalizeExport({ pxPerCell: 1000 }).pxPerCell).toBe(300);
  expect(normalizeExport({ pxPerCell: 120.7 }).pxPerCell).toBe(121);
  expect(normalizeExport({ kind: 'bogus' as never }).kind).toBe('plan-mj');
  expect(normalizeExport({ paper: 'a0' as never }).paper).toBe('a4');
  expect(normalizeExport({ kind: 'vtt', paper: 'letter', pngGrid: true })).toMatchObject({ kind: 'vtt', paper: 'letter', pngGrid: true });
});

test('champ numérique vidé : valeur par défaut, pas le minimum', () => {
  expect(numberField('')).toBeUndefined();
  expect(numberField('  ')).toBeUndefined();
  expect(numberField('12.5')).toBe(12.5);
  expect(normalizeExport({ cellMm: numberField(''), pxPerCell: numberField('') })).toMatchObject({ cellMm: 25.4, pxPerCell: 100 });
  expect(normalizeExport({ cellMm: numberField('0'), pxPerCell: numberField('0') })).toMatchObject({ cellMm: 10, pxPerCell: 20 });
});

test('messages d\'erreur d\'export en français', () => {
  expect(exportErrorMessage(new CanvasTooLargeError(1, 1))).toBe(t('error.canvasTooLarge'));
  expect(exportErrorMessage(new ImageLoadError())).toBe('Le navigateur n\'a pas pu convertir le plan en image.');
  expect(exportErrorMessage(new Error('boom'))).toBe('L\'export a échoué : boom');
  expect(exportErrorMessage('x')).toBe('L\'export a échoué : x');
});

test('clés de la section Export', () => {
  const keys = [
    'section.export', 'label.exportKind', 'option.export.plan-mj', 'option.export.grand-format', 'option.export.salles',
    'option.export.vtt', 'option.export.plan', 'label.paper', 'option.paper.a4', 'option.paper.a3', 'option.paper.letter',
    'label.cellMm', 'label.maskRooms', 'label.pxPerCell', 'label.pngGrid', 'button.download', 'status.pdf',
    'error.canvasTooLarge', 'error.imageLoad', 'error.export',
  ] as const;
  for (const k of keys) expect(fr[k]).toBeTruthy();
  expect(t('option.export.vtt')).toBe('Image pour VTT (PNG)');
  expect(t('error.canvasTooLarge')).toBe('Image trop grande pour le navigateur : réduisez les pixels par case.');
  expect(t('status.pdf', { done: 2, total: 5 })).toBe('Génération du PDF… (2/5)');
});

test('textes des exports à plusieurs niveaux', () => {
  expect(t('page.footerLevel', { seed: 's', rooms: 6, version: 2, level: 'Sous-sol 1', label: 'Plan', i: 1, total: 4 }))
    .toBe('seed s · 6 salles · v2 · Sous-sol 1 · Plan · 1/4');
  expect(t('page.levelRoomNamed', { level: 'Sous-sol 1', n: 3, name: 'Caserne' })).toBe('Sous-sol 1 — 3. Caserne');
  expect(t('page.levelRoomNamedPart', { level: 'Sous-sol 1', n: 3, name: 'Caserne', i: 1, total: 2 })).toBe('Sous-sol 1 — 3. Caserne — 1/2');
  expect(t('page.levelRoom', { level: 'Étage 1', n: 2 })).toBe('Étage 1 — Salle 2');
  expect(t('page.levelRoomPart', { level: 'Étage 1', n: 2, i: 2, total: 3 })).toBe('Étage 1 — Salle 2 — 2/3');
  expect(t('page.levelLegend', { level: 'Étage 1', title: 'Crypte' })).toBe('Étage 1 — Crypte');
  expect(t('legend.stair', { tag: 'A▼', level: 'Sous-sol 1' })).toBe('A▼ vers Sous-sol 1');
});
