import type { Rect } from '../core/geometry';
import { f } from '../render/fmt';

/**
 * Découpe préalable des tracés pour une page : on retire les sous-tracés entièrement hors du cadre
 * (élargi de `margin` cases). Le rendu est inchangé : la page est de toute façon découpée au cadre,
 * et un sous-tracé fermé hors du cadre ne contribue au remplissage d'aucun point du cadre.
 */

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, Z: 0 };
const TOKEN = /[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

interface Box { minX: number; minY: number; maxX: number; maxY: number }

function near(b: Box, r: Rect, m: number): boolean {
  return b.maxX >= r.x - m && b.minX <= r.x + r.w + m && b.maxY >= r.y - m && b.minY <= r.y + r.h + m;
}

export function rectNear(rect: Rect, view: Rect, margin: number): boolean {
  return near({ minX: rect.x, minY: rect.y, maxX: rect.x + rect.w, maxY: rect.y + rect.h }, view, margin);
}

/** Données `d` réduites aux sous-tracés proches de `view` ; `d` inchangé si une commande n'est pas gérée. */
export function clipPathData(d: string, view: Rect, margin: number): string {
  const tokens = d.match(TOKEN) ?? [];
  const kept: string[] = [];
  let text = '';
  let box: Box | null = null;
  let cx = 0, cy = 0, sx = 0, sy = 0;
  const grow = (x: number, y: number) => {
    if (!box) box = { minX: x, minY: y, maxX: x, maxY: y };
    else {
      box.minX = Math.min(box.minX, x); box.maxX = Math.max(box.maxX, x);
      box.minY = Math.min(box.minY, y); box.maxY = Math.max(box.maxY, y);
    }
  };
  const flush = () => {
    if (text && box && near(box, view, margin)) kept.push(text);
    text = '';
    box = null;
  };
  let i = 0;
  while (i < tokens.length) {
    const cmd = tokens[i]!;
    const upper = cmd.toUpperCase();
    const n = ARGS[upper];
    if (n === undefined || !/[A-Za-z]/.test(cmd)) return d;
    i++;
    const rel = cmd !== upper;
    let first = true;
    do {
      const args: number[] = [];
      for (let k = 0; k < n; k++) {
        const tk = tokens[i++];
        if (tk === undefined || /[A-Za-z]/.test(tk)) return d;
        args.push(Number(tk));
      }
      const ox = rel ? cx : 0, oy = rel ? cy : 0;
      if (upper === 'M') {
        if (first) {
          flush();
          cx = ox + args[0]!; cy = oy + args[1]!;
          sx = cx; sy = cy;
          text = `M${f(cx)} ${f(cy)}`;
          grow(cx, cy);
          first = false;
          continue;
        }
        // Paires implicites après M/m : des L/l.
        text += `${rel ? 'l' : 'L'}${args.join(' ')}`;
        cx = ox + args[0]!; cy = oy + args[1]!;
        grow(cx, cy);
        continue;
      }
      if (!box) grow(cx, cy);
      text += cmd + args.join(' ');
      if (upper === 'Z') { cx = sx; cy = sy; break; }
      if (upper === 'H') cx = ox + args[0]!;
      else if (upper === 'V') cy = oy + args[0]!;
      else {
        for (let k = 0; k < n; k += 2) grow(ox + args[k]!, oy + args[k + 1]!);
        cx = ox + args[n - 2]!; cy = oy + args[n - 1]!;
      }
      grow(cx, cy);
      first = false;
    } while (i < tokens.length && !/[A-Za-z]/.test(tokens[i]!));
  }
  flush();
  return kept.join('');
}
