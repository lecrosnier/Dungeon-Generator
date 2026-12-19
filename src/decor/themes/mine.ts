import type { Theme } from '../types';

export const mine: Theme = {
  id: 'mine',
  floodCorridors: false,
  stairFunctions: ['collapsed-shaft'],
  functions: [
    { id: 'pithead', brazier: true, place: ['E'], repeat: false, recipe: [
      { prop: 'minecart', rule: 'scatter', count: [1, 2] },
      { prop: 'crate', rule: 'wall', count: [2, 4] },
      { prop: 'barrel', rule: 'wall', count: [1, 2] },
      { prop: 'tool-rack', rule: 'wall', count: [1, 1] },
    ] },
    { id: 'extraction-gallery', place: [], repeat: true, recipe: [
      { prop: 'ore', rule: 'wall', count: [3, 5] },
      { prop: 'boulder', rule: 'scatter', count: [2, 4] },
      { prop: 'minecart', rule: 'scatter', count: [1, 1] },
    ] },
    { id: 'ore-depot', place: [], repeat: true, recipe: [
      { prop: 'ore', rule: 'wall', count: [4, 7] },
      { prop: 'minecart', rule: 'scatter', count: [1, 3] },
      { prop: 'crate', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'tool-store', place: [], repeat: false, recipe: [
      { prop: 'tool-rack', rule: 'wall', count: [3, 5] },
      { prop: 'crate', rule: 'wall', count: [2, 3] },
      { prop: 'barrel', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'miners-dormitory', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'table', rule: 'center', count: [1, 1] },
      { prop: 'bedroll', rule: 'wall-row', count: [4, 7] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'foundry', brazier: true, place: [], repeat: false, recipe: [
      { prop: 'anvil', near: 'forge', fixedCount: true, gap: 1, rule: 'center', count: [1, 1] },
      { prop: 'forge', essential: true, fixedCount: true, rule: 'wall', count: [1, 1] },
      { prop: 'barrel', rule: 'wall', count: [2, 3] },
      { prop: 'ore', rule: 'wall', count: [1, 3] },
    ] },
    { id: 'collapsed-shaft', place: [], repeat: false, recipe: [
      { prop: 'chasm', rule: 'center', count: [1, 1] },
      { prop: 'boulder', rule: 'scatter', count: [4, 6] },
      { prop: 'ore', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'cursed-vein', place: ['F'], repeat: false, recipe: [
      { prop: 'crystals', rule: 'wall', count: [3, 5] },
      { prop: 'crystals', rule: 'scatter', count: [2, 3] },
      { prop: 'skull', rule: 'scatter', count: [1, 3] },
      { prop: 'bones', rule: 'scatter', count: [2, 3] },
    ] },
  ],
};
