import type { Theme } from '../types';

export const sewer: Theme = {
  id: 'sewer',
  floodCorridors: true,
  functions: [
    { id: 'outfall', place: ['E'], repeat: false, recipe: [
      { prop: 'grate', rule: 'center', count: [1, 1] },
    ] },
    { id: 'collector', place: [], repeat: true, water: 'flood', recipe: [
      { prop: 'grate', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'cistern', place: ['G'], repeat: false, water: 'pool', recipe: [] },
    { id: 'valve-room', place: [], repeat: false, recipe: [
      { prop: 'valve', near: 'entrance', gap: 1, rule: 'wall', count: [2, 3] },
    ] },
    { id: 'sewer-workers-store', place: [], repeat: false, recipe: [
      { prop: 'crate', rule: 'wall', count: [2, 5] },
      { prop: 'shelf', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'smugglers-den', place: [], repeat: false, recipe: [
      { prop: 'crate', rule: 'wall', count: [2, 4] },
      { prop: 'barrel', rule: 'wall', count: [2, 3] },
      { prop: 'table', essential: true, rule: 'center', count: [1, 1] },
    ] },
    { id: 'settling-basin', place: [], repeat: false, water: 'pool', recipe: [] },
    { id: 'beast-lair', place: ['F'], repeat: false, recipe: [
      { prop: 'bones', rule: 'scatter', count: [3, 6] },
      { prop: 'refuse', rule: 'scatter', count: [2, 5] },
    ] },
  ],
};
