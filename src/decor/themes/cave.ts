import type { Theme } from '../types';

export const cave: Theme = {
  id: 'cave',
  floodCorridors: false,
  functions: [
    { id: 'entrance-cave', place: ['E'], repeat: false, recipe: [
      { prop: 'boulder', rule: 'scatter', count: [4, 7] },
      { prop: 'bones', rule: 'scatter', count: [1, 3] },
    ] },
    { id: 'den', place: [], repeat: true, recipe: [
      { prop: 'nest', essential: true, rule: 'center', count: [1, 1] },
      { prop: 'bones', rule: 'scatter', count: [3, 5] },
      { prop: 'skull', rule: 'scatter', count: [1, 2] },
      { prop: 'boulder', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'mushroom-farm', place: [], repeat: true, recipe: [
      { prop: 'mushrooms', cluster: 3, rule: 'scatter', count: [6, 10] },
      { prop: 'boulder', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'underground-lake', place: ['G'], repeat: false, water: 'pool', recipe: [
      { prop: 'boulder', rule: 'wall', count: [2, 4] },
      { prop: 'mushrooms', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'chasm', place: [], repeat: false, recipe: [
      { prop: 'chasm', essential: true, rule: 'center', count: [1, 1] },
      { prop: 'boulder', rule: 'scatter', count: [3, 5] },
      { prop: 'bones', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'crystal-gallery', place: [], repeat: false, recipe: [
      { prop: 'crystals', rule: 'wall', count: [4, 7] },
      { prop: 'crystals', rule: 'scatter', count: [3, 5] },
      { prop: 'boulder', rule: 'scatter', count: [1, 2] },
    ] },
    { id: 'lair', place: ['F'], repeat: false, recipe: [
      { prop: 'coins', rule: 'center', count: [1, 1] },
      { prop: 'bones', rule: 'scatter', count: [4, 6] },
      { prop: 'skull', rule: 'scatter', count: [2, 4] },
      { prop: 'chest', rule: 'wall', count: [1, 2] },
    ] },
  ],
};
