import { describe, expect, test } from 'vitest';
import { clipPathData, rectNear } from '../src/export/clip';
import { rockToneSvg } from '../src/render/parts/rockTone';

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
  test('commande non gérée : tracé inchangé', () => {
    const d = 'M0 0b1 1';
    expect(clipPathData(d, view, 0)).toBe(d);
  });
  test('arcs : drapeaux collés non gérés, tracé inchangé', () => {
    const d = 'M0 0a1 1 0 01 2 2';
    expect(clipPathData(d, view, 0)).toBe(d);
  });
  test('roche grisée : disques lointains retirés, proches gardés', () => {
    const cells = [{ x: 0, y: 0 }, { x: 11, y: 11 }, { x: 40, y: 3 }, { x: 16, y: 12 }, { x: 12, y: 30 }];
    const d = /d="([^"]*)"/.exec(rockToneSvg(cells))![1]!;
    const disk = (x: number, y: number) => /d="([^"]*)"/.exec(rockToneSvg([{ x, y }]))![1]!;
    const out = clipPathData(d, view, 1);
    expect(out).toBe(disk(11, 11) + disk(16, 12));
    expect(out.length).toBeLessThan(d.length);
  });
  test('arc absolu : point courant suivi, étendue du disque prise en compte', () => {
    // extrémités hors page (y = 9,2) mais demi-cercle de rayon 1 qui y entre (jusqu'à y = 10,2) : gardé
    expect(clipPathData('M11 9.2A1 1 0 0 0 13 9.2M0 0A1 1 0 0 1 1 1', view, 0)).toBe('M11 9.2A1 1 0 0 0 13 9.2');
    // après l'arc, le point courant est (2, 0) : le m relatif suivant part de là ⇒ (11, 11)
    expect(clipPathData('M0 0A1 1 0 0 1 2 0m9 11h1', view, 0)).toBe('M11 11h1');
    // arc relatif : point courant (0,0) + (2,0) ⇒ m relatif depuis (2, 0)
    expect(clipPathData('M0 0a1 1 0 0 1 2 0m9 11h1', view, 0)).toBe('M11 11h1');
  });
  test('arc à rayons trop petits : agrandi comme en SVG', () => {
    // rayons 0,01 entre (0,12) et (8,12) : demi-ellipse étirée jusqu'à x=8 ⇒ proche de la page à marge 2
    expect(clipPathData('M0 12a0.01 0.01 0 0 1 8 0', view, 2)).toBe('M0 12a0.01 0.01 0 0 1 8 0');
  });
  // Une commande émise par le rendu et non gérée désactiverait silencieusement la découpe :
  // un cas par commande réellement émise (M, L, l, H, V, h, v, a, z, Z).
  test.each([
    ['M L Z (murs)', 'M0 0L1 0L1 1ZM11 11L12 11L12 12Z', 'M11 11L12 11L12 12Z'],
    ['M l (hachures)', 'M0 0l1 1M11 11l1 1', 'M11 11l1 1'],
    ['M V / M H (grille carrée)', 'M0 0V3M0 0H3M11 0V20M0 12H20', 'M11 0V20M0 12H20'],
    ['M h v z (sol, bande de roche)', 'M0 0h1v1h-1zM11 11h1v1h-1z', 'M11 11h1v1h-1z'],
    ['M a (roche grisée)', 'M0.15 0.5a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0M11.15 11.5a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0',
      'M11.15 11.5a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0'],
  ])('commande émise par le rendu : %s', (_name, d, expected) => {
    expect(clipPathData(d, view, 1)).toBe(expected);
  });
  test('rectNear', () => {
    expect(rectNear({ x: 8, y: 8, w: 1, h: 1 }, view, 1)).toBe(true);
    expect(rectNear({ x: 7, y: 7, w: 1, h: 1 }, view, 1)).toBe(false);
    expect(rectNear({ x: 16, y: 12, w: 1, h: 1 }, view, 1)).toBe(true);
  });
});
