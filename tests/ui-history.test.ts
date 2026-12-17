import { expect, test } from 'vitest';
import { canHavePillars, togglePillars } from '../src/core/retouches';
import { roomHasPillars } from '../src/render/parts/pillars';
import { addLevelQuery, computeView, rerollQuery, retouchesChangeQuery, type View } from '../src/ui/app';
import { popDraw, pushDraw, type DrawHistory } from '../src/ui/history';

test('plafond de 20, les plus récentes gardées', () => {
  let h: DrawHistory = [];
  for (let i = 0; i < 25; i++) h = pushDraw(h, `q${i}`);
  expect(h).toHaveLength(20);
  expect(h[0]).toBe('q5');
  expect(h[19]).toBe('q24');
});
test('popDraw : vide ⇒ null', () => {
  expect(popDraw([])).toBeNull();
});
test('popDraw rend le plus récent', () => {
  expect(popDraw(pushDraw(pushDraw([], 'a'), 'b'))).toEqual({ query: 'b', history: ['a'] });
});

test('◀ après « + sous-sol » puis « Autre tirage » sur le sous-sol : exactement l\'état précédent, retouches comprises', () => {
  // ◀ rouvre l'état empilé sans vue précédente ; les actions entre-temps passent la vue affichée
  const open = (q: string, previous?: View) => computeView(q, () => 'x', previous);
  const g = open('seed=mn&rooms=8&th=castle');
  const lv = g.dungeon.levels[0]!;
  const room = lv.rooms.find((r) => canHavePillars(r) && roomHasPillars(r, lv))!.id;
  const withPil = open(retouchesChangeQuery(g, togglePillars(g.retouches, lv, room, roomHasPillars)), g);
  // « + sous-sol » empile l'état d'avant, puis « Autre tirage » sur le sous-sol empile l'état après l'ajout
  let h: DrawHistory = pushDraw([], withPil.query);
  const added = open(addLevelQuery(withPil, 'down'), withPil);
  h = pushDraw(h, added.query);
  const rerolled = open(rerollQuery(added, 'autre'), added);
  expect(rerolled.query).not.toBe(added.query);
  const popped = popDraw(h)!;
  const restored = open(popped.query);
  expect(restored.query).toBe(added.query);
  expect(restored.floor).toBe(-1);
  expect(restored.svg).toBe(added.svg);
  expect(restored.stack).toEqual(added.stack);
  expect(restored.stack.levels.find((l) => l.floor === 0)!.retouchesQuery).toBe(`pil=${room}`);
  const first = open(popDraw(popped.history)!.query);
  expect(first.query).toBe(withPil.query);
  expect(first.retouches.pillars).toEqual([room]);
});
