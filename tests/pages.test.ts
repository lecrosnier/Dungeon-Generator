import { describe, expect, test } from 'vitest';
import { normalizeParams } from '../src/core/params';
import type { Rect } from '../src/core/geometry';
import { pointKey } from '../src/core/geometry';
import {
  PAPERS, assemblyOverlay, exportFileName, footerText, gmPage, levelFileNames, roomFloorFilter, roomPages, tilePages,
} from '../src/export/pages';
import { generate } from '../src/gen/generate';
import type { Level } from '../src/core/model';
import { levelOf } from './helpers';

const all = () => true;

describe('plan MJ', () => {
  test('échelle maximale et dessin dans la zone imprimable moins la bande de pied', () => {
    const frame = { x: 0, y: 0, w: 20, h: 10 };
    const p = gmPage(frame, 'a4');
    expect(p.widthMm).toBe(297); // paysage : 285/20 = 14,25 > portrait 198/20 = 9,9
    expect(p.mmPerCell).toBeCloseTo(14.25);
    expect(p.label).toBe('Plan');
    expect(p.drawXmm).toBeGreaterThanOrEqual(6);
    expect(p.drawYmm).toBeGreaterThanOrEqual(6);
    expect(p.drawXmm + 20 * p.mmPerCell).toBeLessThanOrEqual(p.widthMm - 6 + 1e-9);
    expect(p.drawYmm + 10 * p.mmPerCell).toBeLessThanOrEqual(p.heightMm - 6 - 4 + 1e-9);
  });
  test('égalité d\'échelle : portrait', () => {
    const p = gmPage({ x: 0, y: 0, w: 10, h: 10 }, 'a4');
    expect(p.widthMm).toBe(210);
    expect(p.drawXmm).toBeCloseTo(6); // largeur limitante : pas de décalage horizontal
    expect(p.drawYmm).toBeGreaterThan(6); // centré verticalement
  });
  test('cadre vide ou nul : page valide, sans NaN', () => {
    for (const frame of [{ x: 0, y: 0, w: 0, h: 0 }, { x: 3, y: 3, w: 0, h: 5 }]) {
      const p = gmPage(frame, 'a4');
      for (const v of [p.mmPerCell, p.drawXmm, p.drawYmm, p.widthMm, p.heightMm]) expect(Number.isFinite(v)).toBe(true);
    }
    expect(tilePages({ x: 0, y: 0, w: 0, h: 0 }, 'a4', 25.4, all).tiles).toHaveLength(0);
  });
});

describe('tuiles', () => {
  test('tuiles A4 1 pouce : 7 colonnes × 11 lignes en portrait', () => {
    const r = tilePages({ x: 0, y: 0, w: 7, h: 11 }, 'a4', 25.4, all);
    expect(r.tiles).toHaveLength(1);
    expect(r.tiles[0]!.widthMm).toBe(210);
    expect(r.tiles[0]!.view).toEqual({ x: 0, y: 0, w: 7, h: 11 });
    expect(r.tiles[0]!.label).toBe('A1');
    expect(r.assembly.label).toBe('Assemblage');
  });
  test('les coupes tombent sur la grille et couvrent tout le cadre sans recouvrement', () => {
    const frame = { x: -4, y: 5, w: 30, h: 30 };
    const r = tilePages(frame, 'a4', 25.4, all);
    const seen = new Map<string, number>();
    for (const t of r.tiles) {
      expect(Number.isInteger(t.view.x) && Number.isInteger(t.view.y)).toBe(true);
      expect(Number.isInteger(t.view.w) && Number.isInteger(t.view.h)).toBe(true);
      for (let y = t.view.y; y < t.view.y + t.view.h; y++) {
        for (let x = t.view.x; x < t.view.x + t.view.w; x++) seen.set(`${x},${y}`, (seen.get(`${x},${y}`) ?? 0) + 1);
      }
    }
    expect(seen.size).toBe(30 * 30);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
    for (const k of seen.keys()) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      expect(x >= frame.x && x < frame.x + frame.w && y >= frame.y && y < frame.y + frame.h).toBe(true);
    }
    // alignement sur frame.x / frame.y
    expect(r.tiles[0]!.view.x).toBe(frame.x);
    expect(r.tiles[0]!.view.y).toBe(frame.y);
  });
  test('orientation qui minimise les pages (paysage pour 22×7)', () => {
    const r = tilePages({ x: 0, y: 0, w: 22, h: 7 }, 'a4', 25.4, all);
    // paysage : 11 colonnes × 7 lignes ⇒ 2 pages ; portrait : 7×11 ⇒ 4 pages
    expect(r.tiles).toHaveLength(2);
    expect(r.tiles[0]!.widthMm).toBe(297);
  });
  test('égalité de nombre de pages : portrait', () => {
    const r = tilePages({ x: 0, y: 0, w: 7, h: 7 }, 'a4', 25.4, all);
    expect(r.tiles[0]!.widthMm).toBe(210);
  });
  test('tuile vide omise et listée', () => {
    const frame = { x: 0, y: 0, w: 14, h: 11 }; // portrait : 2 tuiles (A1, A2)
    const r = tilePages(frame, 'a4', 25.4, (x) => x < 7);
    expect(r.tiles.map((t) => t.label)).toEqual(['A1']);
    expect(r.omitted).toEqual(['A2']);
    expect(r.omittedTiles[0]!.view).toEqual({ x: 7, y: 0, w: 7, h: 11 });
  });
  test('repères : lettre = ligne, chiffre = colonne', () => {
    const r = tilePages({ x: 0, y: 0, w: 14, h: 22 }, 'a4', 25.4, all);
    expect(r.tiles.map((t) => t.label)).toEqual(['A1', 'A2', 'B1', 'B2']);
    expect(r.tiles[1]!.col).toBe(1);
    expect(r.tiles[2]!.row).toBe(1);
  });
});

describe('pages de salle', () => {
  const big = levelOf([{ x: 10, y: 10, w: 8, h: 8 }], [], []);
  test('salle 8×8 : ni portrait ni paysage, 4 pages « Salle N — i/4 »', () => {
    const pages = roomPages(big, 'a4', 25.4, true);
    expect(pages.map((p) => p.label)).toEqual(['Salle 0 — 1/4', 'Salle 0 — 2/4', 'Salle 0 — 3/4', 'Salle 0 — 4/4']);
    expect(pages[0]!.view).toEqual({ x: 8, y: 8, w: 7, h: 11 });
  });
  test('petite salle : une page portrait cadrée salle + 2', () => {
    const lvl = levelOf([{ x: 0, y: 0, w: 3, h: 3 }, { x: 10, y: 10, w: 2, h: 2 }], [], []);
    const pages = roomPages(lvl, 'a4', 25.4, false);
    expect(pages.map((p) => p.label)).toEqual(['Salle 0', 'Salle 1']);
    expect(pages[0]!.view).toEqual({ x: -2, y: -2, w: 7, h: 7 });
    expect(pages[0]!.widthMm).toBe(210);
    expect(pages[0]!.mmPerCell).toBe(25.4);
  });
  test('salle large : paysage', () => {
    const lvl = levelOf([{ x: 0, y: 0, w: 6, h: 2 }], [], []); // cadre 10×6
    const pages = roomPages(lvl, 'a4', 25.4, false);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.widthMm).toBe(297);
  });
  test('masque activé : floorFilter ; désactivé : aucun', () => {
    const lvl = levelOf([{ x: 0, y: 0, w: 3, h: 3 }], [], []);
    expect(roomPages(lvl, 'a4', 25.4, true)[0]!.floorFilter).toBeInstanceOf(Set);
    expect(roomPages(lvl, 'a4', 25.4, false)[0]!.floorFilter).toBeUndefined();
    expect('floorFilter' in roomPages(lvl, 'a4', 25.4, false)[0]!).toBe(false);
  });
});

/** Vérifie que chaque case filtrée de chaque salle est sur ses pages, à ≥ 1 case du bord du cadre. */
function expectFilteredCellsInside(lvl: Level): void {
  const pages = roomPages(lvl, 'a4', 25.4, true);
  for (const room of lvl.rooms) {
    const own = pages.filter((p) => p.label === `Salle ${room.id}` || p.label.startsWith(`Salle ${room.id} — `));
    expect(own.length).toBeGreaterThan(0);
    const x0 = Math.min(...own.map((p) => p.view.x)), y0 = Math.min(...own.map((p) => p.view.y));
    const x1 = Math.max(...own.map((p) => p.view.x + p.view.w)), y1 = Math.max(...own.map((p) => p.view.y + p.view.h));
    for (const k of roomFloorFilter(lvl, room.id)) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      expect(x - 1 >= x0 && y - 1 >= y0 && x + 2 <= x1 && y + 2 <= y1, `salle ${room.id}, case ${k}`).toBe(true);
    }
    // jamais plus petit que salle + 2
    const r = room.shape.rect;
    expect(x0 <= r.x - 2 && y0 <= r.y - 2 && x1 >= r.x + r.w + 2 && y1 >= r.y + r.h + 2).toBe(true);
  }
}

describe('pages de salle masquées : bouts de couloir entiers', () => {
  test('niveau fait main : cadre élargi jusqu\'au couloir + 1', () => {
    // salle 0 : (0..2, 0..2) ; porte (3,1) ; couloir (4,1)…(9,1) ⇒ cases filtrées jusqu'à x = 5
    const corridor = [4, 5, 6, 7, 8, 9].map((x) => ({ x, y: 1 }));
    const lvl = levelOf([{ x: 0, y: 0, w: 3, h: 3 }, { x: 11, y: 0, w: 3, h: 3 }], [corridor], [{ x: 3, y: 1 }, { x: 10, y: 1 }]);
    const masked = roomPages(lvl, 'a4', 25.4, true);
    expect(masked[0]!.view).toEqual({ x: -2, y: -2, w: 9, h: 7 }); // jusqu'à x = 5 + 1 (exclu : 7)
    expect(masked[0]!.label).toBe('Salle 0');
    // sans masque : salle + 2 inchangé
    expect(roomPages(lvl, 'a4', 25.4, false)[0]!.view).toEqual({ x: -2, y: -2, w: 7, h: 7 });
    expectFilteredCellsInside(lvl);
  });
  test('niveau généré : toutes les cases filtrées dans le cadre avec 1 case de marge', () => {
    for (const seed of ['demo', 'big']) {
      expectFilteredCellsInside(generate(normalizeParams({ seed, roomCount: 30 })).levels[0]!);
    }
  });
});

describe('roomFloorFilter', () => {
  test('salle + portes + 2 cases de couloir, pas plus', () => {
    // salle 0 : (0..2, 0..2) ; porte (3,1) ; couloir (4,1)…(9,1) ; salle 1 plus loin
    const corridor = [4, 5, 6, 7, 8, 9].map((x) => ({ x, y: 1 }));
    const lvl = levelOf(
      [{ x: 0, y: 0, w: 3, h: 3 }, { x: 11, y: 0, w: 3, h: 3 }],
      [corridor],
      [{ x: 3, y: 1 }, { x: 10, y: 1 }],
    );
    const s = roomFloorFilter(lvl, 0);
    const expected = new Set<string>();
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) expected.add(pointKey({ x, y }));
    for (const x of [3, 4, 5]) expected.add(pointKey({ x, y: 1 }));
    expect(s).toEqual(expected);
    expect(s.has('10,1')).toBe(false); // porte de l'autre salle
    expect(s.has('6,1')).toBe(false);
  });
  test('connexion directe : la case de porte, pas l\'autre salle', () => {
    const lvl = levelOf([{ x: 0, y: 0, w: 3, h: 3 }, { x: 4, y: 0, w: 3, h: 3 }], [], [{ x: 3, y: 1 }]);
    const s = roomFloorFilter(lvl, 0);
    expect(s.size).toBe(10);
    expect(s.has('3,1')).toBe(true);
    expect(s.has('4,1')).toBe(false);
  });
  test('salle inconnue : ensemble vide', () => {
    expect(roomFloorFilter(levelOf([], [], []), 3).size).toBe(0);
  });
});

describe('pied de page et noms de fichiers', () => {
  test('footerText : format nominal', () => {
    const s = footerText(normalizeParams({ seed: 'abc', roomCount: 12 }), 'A2', 2, 5);
    expect(s).toBe('seed abc · 12 salles · v2 · A2 · 2/5');
  });
  test('footerText : Latin-1 seulement, seed tronquée', () => {
    const s = footerText(normalizeParams({ seed: 'Crypte 🐉 ' + 'x'.repeat(80) }), 'A1', 1, 3);
    expect(s).not.toMatch(/[^\u0000-ÿ]/);
    expect(s).toContain('seed Crypte ? ' + 'x'.repeat(31) + ' ·');
    expect(s).not.toContain('x'.repeat(32));
  });
  test('footerText : tiret long des libellés de salle converti', () => {
    const s = footerText(normalizeParams({ seed: 'a' }), 'Salle 4 — 1/2', 1, 2);
    expect(s).not.toMatch(/[^\u0000-ÿ]/);
    expect(s).toContain('Salle 4 - 1/2');
  });
  test('footerText : caractères de contrôle remplacés par ?', () => {
    const s = footerText(normalizeParams({ seed: 'a\tb\u007fc\u0085d\u009fé' }), 'A1', 1, 1);
    expect(s).toContain('seed a?b?c?d?é ·');
    expect(s).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  });
  test.each([
    ['a/b\\c:d', 'donjon-a-b-c-d-plan-mj.pdf'],
    ['🐉', 'donjon-sans-seed-plan-mj.pdf'],
    ['', 'donjon-sans-seed-plan-mj.pdf'],
    ['  my seed  ', 'donjon-my-seed-plan-mj.pdf'],
  ])('exportFileName %j', (seed, name) => {
    expect(exportFileName(seed, 'plan-mj', 'pdf')).toBe(name);
  });
  test('footerText : nom du niveau avant le titre de la page (plusieurs niveaux)', () => {
    const s = footerText(normalizeParams({ seed: 'abc', roomCount: 12 }), 'Plan', 1, 6, 'Étage 1');
    expect(s).toBe('seed abc · 12 salles · v2 · Étage 1 · Plan · 1/6');
  });
  test('exportFileName et levelFileNames : suffixe du niveau, aucun pour un seul niveau', () => {
    expect(exportFileName('abc', 'vtt', 'png', 1)).toBe('donjon-abc-vtt-etage-1.png');
    expect(exportFileName('abc', 'vtt', 'png', 0)).toBe('donjon-abc-vtt-rez-de-chaussee.png');
    expect(exportFileName('abc', 'plan', 'svg', -2)).toBe('donjon-abc-plan-sous-sol-2.svg');
    const blob = new Blob([]);
    expect(levelFileNames([{ floor: 0, blob }], 'abc', 'vtt', 'png').map((f) => f.name)).toEqual(['donjon-abc-vtt.png']);
    expect(levelFileNames([{ floor: 0, blob }, { floor: -1, blob }], 'abc', 'plan', 'svg').map((f) => f.name))
      .toEqual(['donjon-abc-plan-rez-de-chaussee.svg', 'donjon-abc-plan-sous-sol-1.svg']);
  });
  test('exportFileName : seed exotique de 500 caractères', () => {
    const seed = ('é/\\: 🐉 ab').repeat(60);
    const name = exportFileName(seed, 'salles', 'svg');
    expect(name).toMatch(/^donjon-[A-Za-z0-9-]+-salles\.svg$/);
    expect(name.length).toBeLessThanOrEqual('donjon-'.length + 40 + '-salles.svg'.length);
    expect(name).not.toMatch(/--/);
  });
});

test('assemblyOverlay : un cadre et un repère par tuile, tuiles omises barrées', () => {
  const v = (x: number): Rect => ({ x, y: 0, w: 7, h: 11 });
  const svg = assemblyOverlay([{ view: v(0), label: 'A1' }, { view: v(7), label: 'A2' }], ['A2']);
  expect(svg).toContain('>A1<');
  expect(svg).toContain('>A2<');
  expect(svg.match(/<rect /g)).toHaveLength(2);
  expect(svg.match(/<path /g)).toHaveLength(1);
});

test('PAPERS', () => {
  expect(PAPERS.letter).toEqual({ w: 215.9, h: 279.4 });
});
