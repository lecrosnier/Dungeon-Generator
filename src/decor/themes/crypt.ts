import type { Theme } from '../types';

export const crypt: Theme = {
  id: 'crypt',
  floodCorridors: false,
  stairFunctions: ['entrance-chapel'],
  functions: [
    { id: 'entrance-chapel', brazier: true, place: ['E'], repeat: false, recipe: [
      { prop: 'altar', rule: 'center', count: [1, 1] },
      { prop: 'brazier', rule: 'corner', count: [2, 4] },
      { prop: 'candles', rule: 'scatter', count: [2, 4] },
    ] },
    { id: 'ossuary', place: [], repeat: true, recipe: [
      { prop: 'bones', rule: 'wall', count: [3, 6] },
      { prop: 'skull', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'vault', place: ['P'], repeat: true, recipe: [
      { prop: 'coffin', rule: 'wall-row', count: [2, 5] },
    ] },
    { id: 'embalming-room', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'table', rule: 'center', count: [1, 1] },
      { prop: 'urn', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'offering-room', place: [], repeat: false, recipe: [
      { prop: 'urn', rule: 'wall', count: [2, 4] },
      { prop: 'candles', rule: 'scatter', count: [2, 3] },
      { prop: 'chest', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'necropolis', place: ['G'], repeat: false, aisle: true, recipe: [
      { prop: 'sarcophagus', rule: 'row', count: 'fill' },
    ] },
    { id: 'lord-tomb', place: ['F'], repeat: false, recipe: [
      { prop: 'sarcophagus', essential: true, rule: 'center', count: [1, 1] },
      { prop: 'statue', rule: 'corner', count: [2, 4] },
      { prop: 'urn', rule: 'wall', count: [2, 3] },
      { prop: 'candles', rule: 'scatter', count: [2, 4] },
    ] },
    { id: 'funeral-treasury', place: ['F', 'P'], repeat: false, recipe: [
      { prop: 'chest', rule: 'wall', count: [2, 4] },
      { prop: 'urn', rule: 'wall', count: [1, 3] },
    ] },
  ],
};
