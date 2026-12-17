/** Recalcul différé : `later` attend une pause de `delayMs` après le dernier appel ; `now` exécute tout de suite et annule l'attente. */
export function createScheduler(delayMs = 150): { later(run: () => void): void; now(run: () => void): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    later(run) {
      cancel();
      timer = setTimeout(() => {
        timer = undefined;
        run();
      }, delayMs);
    },
    now(run) {
      cancel();
      run();
    },
    cancel,
  };
}

/**
 * Montage du panneau sur le planificateur, sans DOM : `deferred` (saisie, `input`) attend une pause puis relit
 * réglages et rendu au déclenchement ; `now` (validation, `change`) appelle `onChange` tout de suite et annule
 * l'attente ; `cancel` (le panneau remis à jour sur une autre vue, `set`) abandonne la saisie en attente.
 */
export function createPanelRuns<P, R>(onChange: (p: P, r: R) => void, delayMs = 150): {
  deferred(readParams: () => P, readRender: () => R): void;
  now(p: P, r: R): void;
  cancel(): void;
} {
  const scheduler = createScheduler(delayMs);
  return {
    deferred(readParams, readRender) {
      scheduler.later(() => onChange(readParams(), readRender()));
    },
    now(p, r) {
      scheduler.now(() => onChange(p, r));
    },
    cancel: scheduler.cancel,
  };
}
