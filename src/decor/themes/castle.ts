import type { Theme } from '../types';

export const castle: Theme = {
  id: 'castle',
  floodCorridors: false,
  // spec §6.2 : cuisine, cellier, salle des gardes ; le château n'a ni cuisine ni cellier : la réserve tient lieu de cellier
  stairFunctions: ['storeroom', 'guard-room'],
  functions: [
    { id: 'guard-room', brazier: true, place: ['E'], repeat: false, recipe: [
      { prop: 'barrel', rule: 'wall', count: [2, 4] },
      { prop: 'table', rule: 'center', count: [1, 1] },
      { prop: 'weapon-rack', essential: true, rule: 'wall', count: [1, 2] },
      { prop: 'chest', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'cells', place: ['P'], repeat: false, recipe: [
      { prop: 'cell-bars', essential: true, rule: 'wall', count: [2, 4] },
      { prop: 'chains', rule: 'wall', count: [2, 4] },
      { prop: 'bones', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'torture-chamber', place: [], repeat: false, recipe: [
      { prop: 'torture-rack', rule: 'center', count: [1, 1] },
      { prop: 'brazier', rule: 'corner', count: [2, 3] },
      { prop: 'chains', rule: 'wall', count: [3, 5] },
      { prop: 'bones', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'armory', place: [], repeat: false, recipe: [
      { prop: 'weapon-rack', rule: 'wall', count: [4, 8] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
      { prop: 'crate', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'barracks', brazier: true, place: [], repeat: true, recipe: [
      { prop: 'bedroll', rule: 'wall-row', count: [4, 8] },
      { prop: 'chest', rule: 'wall', count: [2, 3] },
      { prop: 'weapon-rack', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'storeroom', place: [], repeat: true, recipe: [
      { prop: 'barrel', rule: 'wall', count: [4, 8] },
      { prop: 'crate', rule: 'wall', count: [3, 6] },
      { prop: 'barrel', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'jailer-office', place: [], repeat: false, recipe: [
      { prop: 'desk', rule: 'center', count: [1, 1] },
      { prop: 'shelf', rule: 'wall', count: [2, 3] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
      { prop: 'chains', rule: 'wall', count: [1, 2] },
      { prop: 'barrel', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'well-room', place: [], repeat: false, recipe: [
      { prop: 'well', rule: 'center', count: [1, 1] },
      { prop: 'barrel', rule: 'wall', count: [2, 3] },
      { prop: 'crate', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'audience-hall', brazier: true, place: ['G'], repeat: false, recipe: [
      { prop: 'throne', rule: 'center', count: [1, 1] },
      { prop: 'brazier', rule: 'corner', count: [2, 4] },
      { prop: 'pew', rule: 'row', count: [2, 3] },
      { prop: 'statue', rule: 'wall', count: [4, 6] },
      { prop: 'candles', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'treasury', place: ['F', 'P'], repeat: false, recipe: [
      { prop: 'chest', rule: 'wall', near: 'coins', count: [3, 5] },
      { prop: 'coins', essential: true, rule: 'corner', count: [1, 1], fixedCount: true },
      { prop: 'urn', rule: 'wall', count: [1, 2] },
    ] },
  ],
};
