import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createScheduler } from '../src/ui/schedule';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('plusieurs later en moins de 150 ms ⇒ un seul appel, 150 ms après le dernier', () => {
  const s = createScheduler(150);
  const run = vi.fn();
  s.later(run);
  vi.advanceTimersByTime(100);
  s.later(run);
  vi.advanceTimersByTime(100);
  s.later(run);
  vi.advanceTimersByTime(149);
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000);
  expect(run).toHaveBeenCalledTimes(1);
});

test('now pendant l\'attente ⇒ appel immédiat unique, attente annulée', () => {
  const s = createScheduler(150);
  const waiting = vi.fn();
  const immediate = vi.fn();
  s.later(waiting);
  vi.advanceTimersByTime(50);
  s.now(immediate);
  expect(immediate).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000);
  expect(waiting).not.toHaveBeenCalled();
  expect(immediate).toHaveBeenCalledTimes(1);
});

test('cancel annule l\'attente', () => {
  const s = createScheduler();
  const run = vi.fn();
  s.later(run);
  s.cancel();
  vi.advanceTimersByTime(1000);
  expect(run).not.toHaveBeenCalled();
});

// Même montage que le panneau : `set()` (appelé à chaque nouvelle vue affichée) annule la saisie en attente.
test('une saisie en attente est abandonnée quand le panneau est remis à jour (set)', () => {
  const s = createScheduler(150);
  const applied = vi.fn();
  const set = (): void => s.cancel();
  s.later(applied);
  vi.advanceTimersByTime(100);
  set();
  vi.advanceTimersByTime(1000);
  expect(applied).not.toHaveBeenCalled();
  s.later(applied);
  vi.advanceTimersByTime(150);
  expect(applied).toHaveBeenCalledTimes(1);
});
