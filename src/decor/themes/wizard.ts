import type { Theme } from '../types';

export const wizard: Theme = {
  id: 'wizard',
  floodCorridors: false,
  functions: [
    { id: 'guarded-vestibule', place: ['E'], repeat: false, recipe: [
      { prop: 'statue', rule: 'wall', count: [3, 6] },
      { prop: 'brazier', rule: 'corner', count: [1, 2] },
      { prop: 'candles', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'library', place: [], repeat: true, recipe: [
      { prop: 'bookshelf', rule: 'stacks', count: [5, 10] },
      { prop: 'desk', rule: 'center', count: [1, 1], unlessStacks: true },
      { prop: 'candles', rule: 'scatter', count: [1, 2], unlessStacks: true },
      { prop: 'lectern', rule: 'scatter', count: [1, 2], onlyStacks: true },
      { prop: 'globe', rule: 'scatter', count: [1, 1], onlyStacks: true },
      { prop: 'library-ladder', rule: 'scatter', count: [2, 4], onlyStacks: true },
      { prop: 'book-pile', rule: 'scatter', count: [4, 6], onlyStacks: true },
    ] },
    { id: 'laboratory', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'table', essential: true, fixedCount: true, rule: 'center', count: [1, 1] },
      { prop: 'cauldron', near: 'table', gap: 1, fixedCount: true, rule: 'center', count: [1, 1] },
      { prop: 'shelf', near: 'table', gap: 1, rule: 'wall', count: [2, 4] },
      { prop: 'urn', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'ingredient-store', place: [], repeat: false, recipe: [
      { prop: 'shelf', rule: 'wall', count: [3, 5] },
      { prop: 'barrel', rule: 'wall', count: [2, 3] },
      { prop: 'urn', rule: 'wall', count: [2, 3] },
      { prop: 'crate', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'menagerie', place: [], repeat: false, recipe: [
      { prop: 'cage', rule: 'wall', count: [4, 7] },
      { prop: 'cage', rule: 'scatter', count: [1, 2] },
      { prop: 'bones', rule: 'scatter', count: [1, 3] },
    ] },
    { id: 'summoning-circle', place: [], repeat: false, recipe: [
      { prop: 'summoning-circle', essential: true, rule: 'center', count: [1, 1] },
      { prop: 'candles', rule: 'corner', count: [2, 4] },
      { prop: 'brazier', rule: 'wall', count: [1, 2] },
      { prop: 'bookshelf', rule: 'wall', count: [1, 2] },
      { prop: 'candles', rule: 'scatter', count: [2, 3] },
      { prop: 'skull', rule: 'scatter', count: [2, 3] },
    ] },
    { id: 'apartments', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'bed', rule: 'wall-row', count: [1, 1] },
      { prop: 'desk', rule: 'wall', count: [1, 1] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
      { prop: 'bookshelf', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'observatory', place: [], repeat: false, recipe: [
      { prop: 'telescope', rule: 'center', count: [1, 1] },
      { prop: 'desk', rule: 'wall', count: [1, 2] },
      { prop: 'bookshelf', rule: 'wall', count: [2, 4] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'vault', place: ['F', 'P'], repeat: false, recipe: [
      { prop: 'chest', rule: 'wall', near: 'coins', count: [3, 5] },
      { prop: 'coins', essential: true, rule: 'corner', count: [2, 4] },
      { prop: 'urn', rule: 'wall', count: [1, 2] },
      { prop: 'statue', rule: 'corner', count: [1, 2] },
    ] },
  ],
};
