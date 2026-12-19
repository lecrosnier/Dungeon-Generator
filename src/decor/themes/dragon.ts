import type { Theme } from '../types';

export const dragon: Theme = {
  id: 'dragon',
  floodCorridors: false,
  functions: [
    { id: 'entrance-cave', place: ['E'], repeat: false, recipe: [
      { prop: 'bones', rule: 'scatter', count: [2, 5] },
    ] },
    { id: 'ossuary', place: [], repeat: true, recipe: [
      { prop: 'bones', rule: 'wall', count: [3, 6] },
      { prop: 'skull', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'kobold-dormitory', place: [], repeat: true, recipe: [
      { prop: 'bedroll', rule: 'wall', count: [3, 7] },
    ] },
    { id: 'prey-store', place: [], repeat: false, recipe: [
      { prop: 'carcass', rule: 'scatter', count: [2, 4] },
      { prop: 'chains', rule: 'wall', count: [1, 3] },
    ] },
    { id: 'clutch', place: [], repeat: false, recipe: [
      { prop: 'eggs', cluster: 6, fixedCount: true, rule: 'scatter', count: [3, 6] },
    ] },
    { id: 'dragon-hoard', place: ['G', 'F'], repeat: false, aisle: true, recipe: [
      { prop: 'coins', rule: 'center', count: [1, 2] },
      { prop: 'chest', rule: 'scatter', count: [2, 4] },
      { prop: 'scorch', rule: 'scatter', count: [2, 4] },
    ] },
  ],
};
