import type { Theme } from '../types';

export const dwarf: Theme = {
  id: 'dwarf',
  floodCorridors: false,
  stairFunctions: ['storeroom', 'forge'],
  functions: [
    { id: 'guard-room', brazier: true, place: ['E'], repeat: false, recipe: [
      { prop: 'table', rule: 'center', count: [1, 1] },
      { prop: 'barrel', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'armory', place: [], repeat: false, recipe: [
      { prop: 'weapon-rack', rule: 'wall', count: [3, 6] },
    ] },
    { id: 'prison', place: ['P'], repeat: false, recipe: [
      { prop: 'cell-bars', essential: true, rule: 'wall', count: [2, 4] },
      { prop: 'chains', rule: 'wall', count: [2, 3] },
    ] },
    { id: 'barracks', brazier: true, place: [], repeat: true, recipe: [
      { prop: 'bedroll', rule: 'wall-row', count: [4, 8] },
      { prop: 'chest', rule: 'wall', count: [1, 3] },
    ] },
    { id: 'great-hall', brazier: true, place: ['G'], repeat: false, recipe: [
      { prop: 'table-benches', rule: 'center', count: [1, 1] },
      { prop: 'statue', rule: 'corner', count: [2, 4] },
    ] },
    { id: 'forge', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'forge', essential: true, fixedCount: true, rule: 'wall', count: [1, 1] },
      { prop: 'anvil', near: 'forge', fixedCount: true, gap: 1, rule: 'center', count: [1, 1] },
    ] },
    { id: 'storeroom', place: [], repeat: true, recipe: [
      { prop: 'barrel', rule: 'wall', count: [3, 6] },
      { prop: 'crate', rule: 'wall', count: [2, 5] },
    ] },
    { id: 'brewery', place: [], repeat: false, recipe: [
      { prop: 'barrel', rule: 'row', count: [3, 6] },
    ] },
    { id: 'kitchen', place: [], repeat: false, recipe: [
      { prop: 'table', rule: 'center', count: [1, 1] },
      { prop: 'barrel', rule: 'wall', count: [2, 3] },
    ] },
    { id: 'ancestor-chapel', place: [], repeat: false, recipe: [
      { prop: 'statue', rule: 'wall', count: [2, 4] },
      { prop: 'altar', essential: true, rule: 'center', count: [1, 1] },
      { prop: 'brazier', rule: 'corner', count: [2, 4] },
      { prop: 'candles', rule: 'scatter', count: [2, 3] },
    ] },
    { id: 'throne-room', brazier: true, place: ['F'], repeat: false, recipe: [
      { prop: 'throne', rule: 'center', count: [1, 1] },
      { prop: 'brazier', rule: 'corner', count: [2, 4] },
      { prop: 'statue', rule: 'wall', count: [2, 4] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'treasury', place: ['F', 'P'], repeat: false, recipe: [
      { prop: 'chest', rule: 'wall', near: 'coins', count: [2, 4] },
      { prop: 'coins', essential: true, rule: 'corner', count: [2, 4] },
    ] },
  ],
};
