import type { GenerationParams } from '../src/core/model';
import type { RenderOptions } from '../src/render/options';

/**
 * Donjons à un niveau des empreintes `tests/fixtures/exportSingleLevel.ts`, relevées avec le code d'avant les
 * exports multi-niveaux (commit 61212b4) : thème et légende, bâtiment avec sol extérieur, grottes.
 */
export const CASES: Record<string, [Partial<GenerationParams>, Partial<RenderOptions>]> = {
  crypt: [{ seed: 'export-fixture', roomCount: 12 }, { theme: 'crypt' }],
  castle: [{ seed: 'export-castle', roomCount: 10, symmetric: true }, { style: 'blueprint', environment: 'grass', theme: 'castle' }],
  caves: [{ seed: 'export-caves', roomCount: 8, roomShapes: 'caves' }, {}],
};
