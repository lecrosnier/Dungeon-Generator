import { expect, test, vi } from 'vitest';
import { canHavePillars } from '../src/core/retouches';
import * as svg from '../src/render/svg';
import { computeView, startView, tryComputeView } from '../src/ui/app';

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

test('démarrage : un lien dont le calcul échoue donne un donjon par défaut et un message', () => {
  vi.mocked(svg.renderLevel).mockImplementationOnce(() => {
    throw new Error('rendu cassé');
  });
  const view = startView('seed=casse', () => 'x');
  expect(view.messages[0]).toContain('Le lien n\'a pas pu être ouvert');
  expect(view.params.seed).toBe('x');
  expect(view.svg).toContain('<svg');
});

test('démarrage : un lien valide est ouvert tel quel, sans message de lien', () => {
  const view = startView('seed=ok', () => 'x');
  expect(view.params.seed).toBe('ok');
  expect(view.messages.some((m) => m.includes('Le lien n\'a pas'))).toBe(false);
});

test('lien avec seed de niveau vide : la génération ne lève pas', () => {
  expect(tryComputeView('seed=test&nv=1,0&e1.seed=', () => 'x')).not.toHaveProperty('error');
});
