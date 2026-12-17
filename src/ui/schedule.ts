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
