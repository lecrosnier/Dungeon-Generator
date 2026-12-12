import type { Theme } from '../types';

export const mine: Theme = {
  id: 'mine',
  floodCorridors: false,
  functions: [
    { id: 'pithead', place: ['E'], repeat: false, recipe: [
      { prop: 'minecart', rule: 'scatter', count: [1, 2] },
      { prop: 'crate', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'extraction-gallery', place: [], repeat: true, recipe: [
      { prop: 'ore', rule: 'wall', count: [2, 4] },
      { prop: 'boulder', rule: 'scatter', count: [1, 3] },
      { prop: 'minecart', rule: 'scatter', count: [1, 1] },
    ] },
    { id: 'ore-depot', place: [], repeat: true, recipe: [
      { prop: 'ore', rule: 'wall', count: [3, 5] },
      { prop: 'minecart', rule: 'scatter', count: [1, 3] },
    ] },
    { id: 'tool-store', place: [], repeat: false, recipe: [
      { prop: 'tool-rack', rule: 'wall', count: [2, 4] },
      { prop: 'crate', rule: 'wall', count: [1, 3] },
    ] },
    { id: 'miners-dormitory', place: [], repeat: false, recipe: [
      { prop: 'bedroll', rule: 'wall', count: [3, 6] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'foundry', place: [], repeat: false, recipe: [
      { prop: 'forge', rule: 'wall', count: [1, 1] },
      { prop: 'anvil', rule: 'center', count: [1, 1] },
      { prop: 'barrel', rule: 'wall', count: [1, 3] },
    ] },
    { id: 'collapsed-shaft', place: [], repeat: false, recipe: [
      { prop: 'chasm', rule: 'center', count: [1, 1] },
      { prop: 'boulder', rule: 'scatter', count: [3, 5] },
    ] },
    { id: 'cursed-vein', place: ['F'], repeat: false, recipe: [
      { prop: 'crystals', rule: 'wall', count: [2, 4] },
      { prop: 'skull', rule: 'scatter', count: [1, 3] },
      { prop: 'bones', rule: 'scatter', count: [2, 3] },
    ] },
  ],
};
