import { expect, test } from 'vitest';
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
