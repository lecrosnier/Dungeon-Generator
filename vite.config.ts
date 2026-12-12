/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Deux projets : les tests de durée (tests/perf.test.ts) tournent seuls, après tous les autres, pour que la charge
// du balayage du placeur et des autres fichiers en parallèle ne fausse pas leurs mesures. testTimeout : un test
// CPU peut dépasser 5 s sous charge.
export default defineConfig({
  test: {
    testTimeout: 20_000,
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/**/*.test.ts'], exclude: ['tests/perf.test.ts'], sequence: { groupOrder: 1 } } },
      { extends: true, test: { name: 'perf', include: ['tests/perf.test.ts'], fileParallelism: false, sequence: { groupOrder: 2 } } },
    ],
  },
});
