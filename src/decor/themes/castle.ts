import type { Theme } from '../types';

export const castle: Theme = {
  id: 'castle',
  floodCorridors: false,
  functions: [
    { id: 'guard-room', place: ['E'], repeat: false, recipe: [
      { prop: 'table', rule: 'center', count: [1, 1] },
      { prop: 'barrel', rule: 'wall', count: [1, 3] },
    ] },
    { id: 'cells', place: ['P'], repeat: false, recipe: [
      { prop: 'cell-bars', rule: 'wall', count: [2, 4] },
      { prop: 'chains', rule: 'wall', count: [2, 3] },
    ] },
    { id: 'torture-chamber', place: [], repeat: false, recipe: [
      { prop: 'torture-rack', rule: 'center', count: [1, 1] },
      { prop: 'brazier', rule: 'corner', count: [1, 2] },
      { prop: 'chains', rule: 'wall', count: [2, 3] },
    ] },
    { id: 'armory', place: [], repeat: false, recipe: [
      { prop: 'weapon-rack', rule: 'wall', count: [3, 6] },
    ] },
    { id: 'barracks', place: [], repeat: true, recipe: [
      { prop: 'bedroll', rule: 'wall', count: [4, 8] },
      { prop: 'chest', rule: 'wall', count: [1, 3] },
    ] },
    { id: 'storeroom', place: [], repeat: true, recipe: [
      { prop: 'barrel', rule: 'wall', count: [3, 6] },
      { prop: 'crate', rule: 'wall', count: [2, 5] },
    ] },
    { id: 'jailer-office', place: [], repeat: false, recipe: [
      { prop: 'desk', rule: 'center', count: [1, 1] },
      { prop: 'shelf', rule: 'wall', count: [1, 2] },
      { prop: 'chest', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'well-room', place: [], repeat: false, recipe: [
      { prop: 'well', rule: 'center', count: [1, 1] },
    ] },
    { id: 'audience-hall', place: ['G'], repeat: false, recipe: [
      { prop: 'throne', rule: 'center', count: [1, 1] },
      { prop: 'statue', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'treasury', place: ['F', 'P'], repeat: false, recipe: [
      { prop: 'chest', rule: 'wall', count: [2, 4] },
      { prop: 'coins', rule: 'scatter', count: [2, 4] },
    ] },
  ],
};
