import type { DoorMix } from '../core/model';

export const DOOR_MIX_KEYS = ['locked', 'secret', 'portcullis', 'arch'] as const;

/** Maximum de chaque curseur de types de portes : 100 − somme des autres, pour que la somme reste ≤ 100 (§8). */
export function doorMixCaps(mix: DoorMix): DoorMix {
  const sum = DOOR_MIX_KEYS.reduce((s, k) => s + mix[k], 0);
  const cap = (k: keyof DoorMix): number => Math.max(0, 100 - (sum - mix[k]));
  return { locked: cap('locked'), secret: cap('secret'), portcullis: cap('portcullis'), arch: cap('arch') };
}
