import type { Theme } from '../types';

export const elven: Theme = {
  id: 'elven',
  floodCorridors: false,
  functions: [
    { id: 'portico', place: ['E'], repeat: false, recipe: [
      { prop: 'statue', rule: 'wall', count: [3, 6] },
      { prop: 'tree', rule: 'corner', count: [1, 2] },
    ] },
    { id: 'inner-garden', place: ['G'], repeat: false, recipe: [
      { prop: 'fountain', essential: true, rule: 'center', count: [1, 1] },
      { prop: 'tree', near: 'fountain', gap: 1, rule: 'scatter', count: [7, 12] },
      { prop: 'statue', rule: 'wall', count: [3, 5] },
    ] },
    { id: 'hall-of-songs', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'statue', rule: 'wall', count: [3, 5] },
      { prop: 'candles', rule: 'scatter', count: [2, 3] },
      { prop: 'urn', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'library', place: [], repeat: false, recipe: [
      { prop: 'bookshelf', rule: 'stacks', count: [5, 10] },
      { prop: 'desk', rule: 'center', count: [1, 1], unlessStacks: true },
      { prop: 'candles', rule: 'scatter', count: [1, 1], unlessStacks: true },
      { prop: 'lectern', rule: 'scatter', count: [1, 2], onlyStacks: true },
      { prop: 'globe', rule: 'scatter', count: [1, 1], onlyStacks: true },
      { prop: 'library-ladder', rule: 'scatter', count: [2, 4], onlyStacks: true },
      { prop: 'book-pile', rule: 'scatter', count: [4, 5], onlyStacks: true },
    ] },
    { id: 'baths', place: [], repeat: false, water: 'bath', recipe: [
      { prop: 'urn', rule: 'wall', count: [1, 3] },
      { prop: 'statue', rule: 'corner', count: [1, 2] },
    ] },
    { id: 'apartments', brazier: true, place: [], repeat: true, recipe: [
      { prop: 'bed', rule: 'wall-row', count: [1, 2] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
      { prop: 'desk', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'council-chamber', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'round-table', essential: true, rule: 'center', count: [1, 1] },
      { prop: 'statue', rule: 'corner', count: [2, 4] },
      { prop: 'candles', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'moon-sanctuary', place: ['F'], repeat: false, recipe: [
      { prop: 'fountain', rule: 'center', count: [1, 1] },
      { prop: 'altar', rule: 'wall', count: [1, 1] },
      { prop: 'tree', rule: 'corner', count: [2, 4] },
      { prop: 'statue', rule: 'wall', count: [2, 3] },
      { prop: 'candles', rule: 'scatter', count: [2, 4] },
    ] },
  ],
};
