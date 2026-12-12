import type { Theme } from '../types';

export const elven: Theme = {
  id: 'elven',
  floodCorridors: false,
  functions: [
    { id: 'portico', place: ['E'], repeat: false, recipe: [
      { prop: 'statue', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'inner-garden', place: ['G'], repeat: false, recipe: [
      { prop: 'fountain', rule: 'center', count: [1, 1] },
      { prop: 'tree', rule: 'scatter', count: [3, 6] },
    ] },
    { id: 'hall-of-songs', place: [], repeat: false, recipe: [
      { prop: 'statue', rule: 'wall', count: [2, 4] },
      { prop: 'candles', rule: 'wall', count: [1, 3] },
    ] },
    { id: 'library', place: [], repeat: false, recipe: [
      { prop: 'bookshelf', rule: 'wall', count: [3, 6] },
      { prop: 'desk', rule: 'center', count: [1, 1] },
    ] },
    { id: 'baths', place: [], repeat: false, water: 'pool', recipe: [] },
    { id: 'apartments', place: [], repeat: true, recipe: [
      { prop: 'bed', rule: 'wall', count: [1, 2] },
      { prop: 'chest', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'council-chamber', place: [], repeat: false, recipe: [
      { prop: 'round-table', rule: 'center', count: [1, 1] },
      { prop: 'statue', rule: 'corner', count: [2, 4] },
    ] },
    { id: 'moon-sanctuary', place: ['F'], repeat: false, recipe: [
      { prop: 'altar', rule: 'wall', count: [1, 1] },
      { prop: 'fountain', rule: 'center', count: [1, 1] },
      { prop: 'statue', rule: 'corner', count: [2, 4] },
    ] },
  ],
};
