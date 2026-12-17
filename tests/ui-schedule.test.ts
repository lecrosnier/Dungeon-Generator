import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createPanelRuns, createScheduler } from '../src/ui/schedule';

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

describe('montage du panneau (createPanelRuns)', () => {
  test('une saisie en attente est abandonnée quand le panneau est remis à jour (set ⇒ cancel)', () => {
    const onChange = vi.fn();
    const runs = createPanelRuns<number, string>(onChange, 150);
    runs.deferred(() => 1, () => 'a');
    vi.advanceTimersByTime(100);
    runs.cancel();
    vi.advanceTimersByTime(1000);
    expect(onChange).not.toHaveBeenCalled();
    // la saisie suivante repart normalement
    runs.deferred(() => 2, () => 'b');
    vi.advanceTimersByTime(150);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(2, 'b');
  });

  test('un appel immédiat (change) annule la saisie en attente', () => {
    const onChange = vi.fn();
    const runs = createPanelRuns<number, string>(onChange, 150);
    runs.deferred(() => 1, () => 'saisie');
    vi.advanceTimersByTime(50);
    runs.now(7, 'valide');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(7, 'valide');
    vi.advanceTimersByTime(1000);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test('la saisie différée relit réglages et rendu au déclenchement, pas à l\'appel', () => {
    const onChange = vi.fn();
    const runs = createPanelRuns<number, string>(onChange, 150);
    let params = 1;
    let render = 'avant';
    const readParams = vi.fn(() => params);
    const readRender = vi.fn(() => render);
    runs.deferred(readParams, readRender);
    expect(readParams).not.toHaveBeenCalled();
    expect(readRender).not.toHaveBeenCalled();
    params = 2;
    render = 'après';
    vi.advanceTimersByTime(150);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(2, 'après');
  });
});
