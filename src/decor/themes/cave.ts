import type { Theme } from '../types';

export const cave: Theme = {
  id: 'cave',
  floodCorridors: false,
  functions: [
    { id: 'entrance-cave', place: ['E'], repeat: false, recipe: [
      { prop: 'boulder', rule: 'scatter', count: [3, 5] },
    ] },
    { id: 'den', place: [], repeat: true, recipe: [
      { prop: 'nest', rule: 'center', count: [1, 1] },
      { prop: 'bones', rule: 'scatter', count: [2, 4] },
    ] },
    { id: 'mushroom-farm', place: [], repeat: false, recipe: [
      { prop: 'mushrooms', rule: 'scatter', count: [4, 6] },
    ] },
    { id: 'underground-lake', place: ['G'], repeat: false, water: 'pool', recipe: [] },
    { id: 'chasm', place: [], repeat: false, recipe: [
      { prop: 'chasm', rule: 'center', count: [1, 1] },
      { prop: 'boulder', rule: 'scatter', count: [2, 4] },
    ] },
    { id: 'crystal-gallery', place: [], repeat: false, recipe: [
      { prop: 'crystals', rule: 'wall', count: [2, 4] },
      { prop: 'crystals', rule: 'scatter', count: [2, 4] },
    ] },
    { id: 'lair', place: ['F'], repeat: false, recipe: [
      { prop: 'bones', rule: 'scatter', count: [3, 5] },
      { prop: 'skull', rule: 'scatter', count: [2, 3] },
      { prop: 'coins', rule: 'scatter', count: [1, 2] },
    ] },
  ],
};
