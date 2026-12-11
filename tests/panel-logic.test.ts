import { expect, test } from 'vitest';
import { doorMixCaps } from '../src/ui/doorMix';

test('doorMixCaps : maximum de chaque curseur = 100 − somme des autres', () => {
  expect(doorMixCaps({ locked: 0, secret: 0, portcullis: 0, arch: 0 })).toEqual({ locked: 100, secret: 100, portcullis: 100, arch: 100 });
  expect(doorMixCaps({ locked: 30, secret: 20, portcullis: 0, arch: 10 })).toEqual({ locked: 70, secret: 60, portcullis: 40, arch: 50 });
  expect(doorMixCaps({ locked: 100, secret: 0, portcullis: 0, arch: 0 })).toEqual({ locked: 100, secret: 0, portcullis: 0, arch: 0 });
  // somme déjà à 100 : chaque curseur peut seulement garder sa valeur ou baisser
  const full = { locked: 25, secret: 25, portcullis: 25, arch: 25 };
  expect(doorMixCaps(full)).toEqual(full);
});

test('panneau : cinq formes ; Connexion préférée et Nombre de couloirs grisés dans les modes de grotte', async () => {
  const { PANEL_ROOM_SHAPES, lockedInShapes } = await import('../src/ui/panel');
  expect(PANEL_ROOM_SHAPES).toEqual(['rect', 'varied', 'caves', 'cavern', 'mixed']);
  expect(lockedInShapes('rect')).toEqual({ connection: false, round: false });
  expect(lockedInShapes('varied')).toEqual({ connection: false, round: false });
  expect(lockedInShapes('caves')).toEqual({ connection: true, round: true });
  expect(lockedInShapes('cavern')).toEqual({ connection: true, round: true });
  // Mixte : les salles taillées peuvent être rondes
  expect(lockedInShapes('mixed')).toEqual({ connection: true, round: false });
});
