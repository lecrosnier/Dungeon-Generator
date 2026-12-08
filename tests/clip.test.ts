import { describe, expect, test } from 'vitest';
import { clipPathData, rectNear } from '../src/export/clip';

const view = { x: 10, y: 10, w: 5, h: 5 };

describe('découpe des tracés hors page', () => {
  test('sous-tracés lointains retirés, proches gardés', () => {
    const d = 'M0 0l1 1M11 11L12 12M30 30h1v1zM15.5 12h1';
    expect(clipPathData(d, view, 1)).toBe('M11 11L12 12M15.5 12h1');
  });
  test('tout hors page : chaîne vide', () => {
    expect(clipPathData('M0 0h2v2h-2z', view, 1)).toBe('');
  });
  test('m relatif : rendu absolu une fois isolé', () => {
    // 2e sous-tracé : m relatif au point courant (0,0) après z ⇒ (11, 11)
    expect(clipPathData('M0 0h1v1h-1zm11 11l1 0 1 1', view, 1)).toBe('M11 11l1 0l1 1');
  });
  test('paires implicites après M et grand sous-tracé traversant la page', () => {
    expect(clipPathData('M0 12 30 12', view, 0)).toBe('M0 12L30 12');
  });
  test('courbes : points de contrôle pris en compte ; nombres collés', () => {
    expect(clipPathData('M0 0c5-1 12 12 1 1M40 40c1 1 2 2 3 3', view, 0)).toBe('M0 0c5 -1 12 12 1 1');
  });
  test('commande non gérée (arc) : tracé inchangé', () => {
    const d = 'M0 0a1 1 0 0 1 2 2';
    expect(clipPathData(d, view, 0)).toBe(d);
  });
  test('rectNear', () => {
    expect(rectNear({ x: 8, y: 8, w: 1, h: 1 }, view, 1)).toBe(true);
    expect(rectNear({ x: 7, y: 7, w: 1, h: 1 }, view, 1)).toBe(false);
    expect(rectNear({ x: 16, y: 12, w: 1, h: 1 }, view, 1)).toBe(true);
  });
});
