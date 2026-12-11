import { expect, test, vi } from 'vitest';
import { canHavePillars } from '../src/core/retouches';
import * as svg from '../src/render/svg';
import { computeView, tryComputeView } from '../src/ui/app';

vi.mock('../src/render/svg', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/svg')>();
  return { ...m, renderLevel: vi.fn(m.renderLevel) };
});

test('rendu en échec : la clé du plan précédent est gardée, les retouches ne sont pas vidées', () => {
  const base = 'seed=echec&rooms=12';
  const room = computeView(base, () => 'x').dungeon.levels[0]!.rooms.find(canHavePillars)!.id;
  expect(computeView(`${base}&pil=${room}`, () => 'x').retouches.pillars).toEqual([room]);
  vi.mocked(svg.renderLevel).mockImplementationOnce(() => {
    throw new Error('rendu cassé');
  });
  // un autre plan dont le rendu échoue : l'aperçu reste sur le plan précédent
  expect(tryComputeView('seed=autre&rooms=12', () => 'x')).toEqual({ error: 'La génération a échoué : rendu cassé' });
  // de retour sur le plan affiché, ses retouches valent toujours
  expect(computeView(`${base}&pil=${room}`, () => 'x').retouches.pillars).toEqual([room]);
});
