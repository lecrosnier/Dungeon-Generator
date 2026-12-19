import type { Theme } from '../types';

export const flotilla: Theme = {
  id: 'flotilla',
  floodCorridors: false,
  functions: [
    { id: 'warehouse', place: [], repeat: true, recipe: [
      { prop: 'cargo-bale', rule: 'cargo', count: [2, 4] },
      { prop: 'crate', rule: 'cargo', count: [3, 5] },
      { prop: 'barrel', rule: 'cargo', count: [2, 5] },
      { prop: 'leaflet-table', rule: 'wall', count: [1, 1], fixedCount: true, underBlockade: 'ration-table' },
    ] },
    { id: 'dock', place: ['E'], repeat: false, water: 'flood', recipe: [
      { prop: 'moored-boat', rule: 'mooring', count: [1, 1], fixedCount: true },
      { prop: 'dock-crane', rule: 'shore', count: [1, 1], fixedCount: true },
      { prop: 'crate', rule: 'corner', count: [2, 4] },
      { prop: 'barrel', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'sail-loft', place: [], repeat: true, recipe: [
      { prop: 'sail', rule: 'center', count: [1, 1], fixedCount: true },
      { prop: 'cloth-roll', rule: 'wall', count: [2, 4] },
      { prop: 'pennant', rule: 'wall', count: [1, 1], fixedCount: true },
    ] },
    { id: 'print-shop', place: [], repeat: false, recipe: [
      { prop: 'printing-press', rule: 'center', count: [1, 1], fixedCount: true },
      { prop: 'type-case', rule: 'wall', count: [1, 2] },
      { prop: 'leaflet-table', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'dry-dock', place: ['G'], repeat: false, recipe: [
      { prop: 'careened-hull', rule: 'center', count: [1, 1], fixedCount: true },
      { prop: 'ship-ribs', rule: 'wall', count: [2, 4] },
      { prop: 'tool-rack', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'council', place: ['F'], repeat: false, recipe: [
      { prop: 'council-chart', rule: 'center', count: [1, 1], fixedCount: true },
      { prop: 'ballot-box', rule: 'wall', count: [1, 1], fixedCount: true },
    ] },
    { id: 'false-store', place: [], repeat: true, recipe: [
      { prop: 'false-rack', rule: 'wall', count: [1, 1], fixedCount: true },
      { prop: 'shelf', rule: 'wall', count: [1, 3] },
      { prop: 'barrel', rule: 'corner', count: [1, 3] },
      { prop: 'crate', rule: 'wall', count: [1, 3] },
    ] },
  ],
};
