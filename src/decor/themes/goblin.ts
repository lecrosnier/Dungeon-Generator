import type { Theme } from '../types';

export const goblin: Theme = {
  id: 'goblin',
  floodCorridors: false,
  functions: [
    { id: 'guard-post', place: ['E'], repeat: false, recipe: [
      { prop: 'crate', rule: 'wall', count: [2, 3] },
      { prop: 'bones', rule: 'scatter', count: [1, 3] },
    ] },
    { id: 'dormitory', place: [], repeat: true, recipe: [
      { prop: 'firepit', rule: 'center', count: [1, 1] },
      { prop: 'bedroll', rule: 'wall', count: [3, 6] },
    ] },
    { id: 'larder', place: [], repeat: false, recipe: [
      { prop: 'carcass', rule: 'wall', count: [1, 3] },
      { prop: 'barrel', rule: 'wall', count: [1, 3] },
      { prop: 'crate', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'wolf-kennel', place: [], repeat: false, recipe: [
      { prop: 'cage', rule: 'wall', count: [2, 4] },
      { prop: 'bones', rule: 'scatter', count: [2, 3] },
      { prop: 'chains', rule: 'wall', count: [1, 2] },
    ] },
    { id: 'feast-hall', place: ['G'], repeat: false, recipe: [
      { prop: 'table-benches', rule: 'center', count: [1, 1] },
      { prop: 'firepit', rule: 'scatter', count: [1, 1] },
      { prop: 'barrel', rule: 'wall', count: [2, 4] },
    ] },
    { id: 'dungeon', place: ['P'], repeat: false, recipe: [
      { prop: 'cell-bars', rule: 'wall', count: [2, 3] },
      { prop: 'chains', rule: 'wall', count: [2, 3] },
    ] },
    { id: 'shaman-hut', place: [], repeat: false, recipe: [
      { prop: 'totem', rule: 'wall', count: [1, 2] },
      { prop: 'cauldron', rule: 'center', count: [1, 1] },
      { prop: 'skull', rule: 'scatter', count: [2, 3] },
    ] },
    { id: 'chief-hall', place: ['F'], repeat: false, recipe: [
      { prop: 'throne', rule: 'center', count: [1, 1] },
      { prop: 'bones', rule: 'scatter', count: [2, 4] },
      { prop: 'skull', rule: 'wall', count: [2, 3] },
    ] },
    { id: 'loot', place: ['F', 'P'], repeat: false, recipe: [
      { prop: 'chest', rule: 'wall', count: [1, 3] },
      { prop: 'coins', rule: 'scatter', count: [1, 3] },
      { prop: 'crate', rule: 'wall', count: [1, 2] },
    ] },
  ],
};
