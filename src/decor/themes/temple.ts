import type { Theme } from '../types';

export const temple: Theme = {
  id: 'temple',
  floodCorridors: false,
  functions: [
    { id: 'narthex', place: ['E'], repeat: false, recipe: [
      { prop: 'statue', rule: 'wall', count: [2, 4] },
      { prop: 'candles', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'nave', place: ['G'], repeat: false, recipe: [
      { prop: 'altar', rule: 'wall', count: [1, 1] },
      { prop: 'pew', rule: 'row', count: 'fill' },
    ] },
    { id: 'sacristy', place: [], repeat: false, recipe: [
      { prop: 'shelf', rule: 'wall', count: [2, 3] },
      { prop: 'chest', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'monk-cells', place: ['P'], repeat: true, recipe: [
      { prop: 'bed', rule: 'wall', count: [1, 2] },
      { prop: 'desk', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'refectory', place: [], repeat: false, recipe: [
      { prop: 'table-benches', rule: 'center', count: [1, 1] },
    ] },
    { id: 'library', place: [], repeat: false, recipe: [
      { prop: 'bookshelf', rule: 'wall', count: [3, 6] },
      { prop: 'desk', rule: 'center', count: [1, 1] },
    ] },
    { id: 'reliquary', place: [], repeat: false, recipe: [
      { prop: 'urn', rule: 'wall', count: [2, 4] },
      { prop: 'chest', rule: 'wall', count: [1, 1] },
      { prop: 'statue', rule: 'corner', count: [1, 2] },
    ] },
    { id: 'crypt', place: [], repeat: false, recipe: [
      { prop: 'sarcophagus', rule: 'wall', count: [1, 3] },
      { prop: 'coffin', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'sanctuary', place: ['F'], repeat: false, recipe: [
      { prop: 'altar', rule: 'center', count: [1, 1] },
      { prop: 'statue', rule: 'corner', count: [2, 4] },
      { prop: 'candles', rule: 'wall', count: [2, 3] },
    ] },
  ],
};
