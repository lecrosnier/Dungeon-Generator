import type { Theme } from '../types';

export const temple: Theme = {
  id: 'temple',
  floodCorridors: false,
  stairFunctions: ['sanctuary', 'sacristy'],
  functions: [
    { id: 'narthex', place: ['E'], repeat: false, recipe: [
      { prop: 'statue', rule: 'wall', count: [2, 4] },
      { prop: 'candles', rule: 'wall', count: [2, 4] },
      { prop: 'urn', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'nave', brazier: true, place: ['G'], repeat: false, aisle: 'altar', recipe: [
      { prop: 'altar', atEnd: true, essential: true, fixedCount: true, rule: 'wall', count: [1, 1] },
      { prop: 'pew', rule: 'row', count: 'fill' },
      { prop: 'statue', rule: 'wall', count: [2, 4] },
      { prop: 'candles', rule: 'scatter', count: [2, 3] },
    ] },
    { id: 'sacristy', place: [], repeat: false, recipe: [
      { prop: 'shelf', rule: 'wall', count: [2, 4] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
      { prop: 'urn', rule: 'wall', count: [1, 2] },
      { prop: 'candles', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'monk-cells', place: ['P'], repeat: true, recipe: [
      { prop: 'bed', rule: 'wall-row', count: [1, 2] },
      { prop: 'desk', rule: 'wall', count: [1, 1] },
      { prop: 'chest', rule: 'wall', count: [1, 1] },
      { prop: 'candles', rule: 'scatter', count: [1, 1] },
    ] },
    { id: 'refectory', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'table-benches', essential: true, rule: 'center', count: [1, 1] },
      { prop: 'barrel', rule: 'wall', count: [2, 3] },
      { prop: 'shelf', rule: 'wall', count: [1, 2] },
      { prop: 'candles', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'library', place: [], repeat: false, recipe: [
      { prop: 'bookshelf', rule: 'stacks', count: [5, 10] },
      { prop: 'desk', rule: 'center', count: [1, 1], unlessStacks: true },
      { prop: 'candles', rule: 'scatter', count: [1, 2], unlessStacks: true },
      { prop: 'lectern', rule: 'scatter', count: [2, 3], onlyStacks: true },
      { prop: 'globe', rule: 'scatter', count: [0, 1], onlyStacks: true },
      { prop: 'library-ladder', rule: 'scatter', count: [2, 3], onlyStacks: true },
      { prop: 'book-pile', rule: 'scatter', count: [4, 5], onlyStacks: true },
    ] },
    { id: 'reliquary', place: [], repeat: false, recipe: [
      { prop: 'urn', rule: 'wall', count: [3, 5] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
      { prop: 'statue', rule: 'corner', count: [2, 4] },
      { prop: 'candles', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'crypt', place: [], repeat: false, recipe: [
      { prop: 'sarcophagus', rule: 'wall', count: [2, 3] },
      { prop: 'coffin', rule: 'wall-row', count: [3, 5] },
      { prop: 'candles', rule: 'scatter', count: [1, 2] },
      { prop: 'bones', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'sanctuary', brazier: true, place: ['F'], repeat: false, recipe: [
      { prop: 'altar', rule: 'center', count: [1, 1] },
      { prop: 'brazier', rule: 'corner', count: [2, 2] },
      { prop: 'statue', rule: 'corner', count: [2, 4] },
      { prop: 'candles', rule: 'wall', count: [3, 5] },
      { prop: 'candles', rule: 'scatter', count: [2, 3] },
      { prop: 'urn', rule: 'wall', count: [1, 2] },
    ] },
  ],
};
