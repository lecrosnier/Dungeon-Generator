import { pointKey } from '../../core/geometry';
import { shapeCells } from '../../core/shapes';
import type { Door, Level } from '../../core/model';
import type { StylePalette } from '../styles';
import { f } from '../fmt';

/** Côté « dedans » d'une porte : le voisin perpendiculaire au mur qui est une salle ou un couloir. */
function inwardOf(door: Door, inside: ReadonlySet<string>): { dx: number; dy: number } {
  const cands = door.orientation === 'h'
    ? [{ dx: 0, dy: 1 }, { dx: 0, dy: -1 }]
    : [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }];
  for (const c of cands) {
    if (inside.has(pointKey({ x: door.at.x + c.dx, y: door.at.y + c.dy }))
      && !inside.has(pointKey({ x: door.at.x - c.dx, y: door.at.y - c.dy }))) return c;
  }
  return cands[0]!;
}

/** Portes (blocs encadrés) ; la porte extérieure ajoute une flèche pointant vers l'intérieur du donjon. */
export function doorsSvg(level: Level, palette: StylePalette, filter?: ReadonlySet<string>): string {
  let inside: Set<string> | null = null;
  let out = '';
  for (const d of level.doors) {
    if (filter && !filter.has(pointKey(d.at))) continue;
    // porte dessinée dans le repère d'un mur horizontal, tournée de 90° pour un mur vertical
    const rot = d.orientation === 'h' ? '' : ' transform="rotate(90 0.5 0.5)"';
    let body = `<g${rot}>`
      + `<rect x="0.02" y="0.14" width="0.17" height="0.72" fill="${palette.ink}"/>`
      + `<rect x="0.82" y="0.14" width="0.17" height="0.72" fill="${palette.ink}"/>`
      + `<rect x="0.16" y="0.24" width="0.68" height="0.52" fill="${palette.paper}" stroke="${palette.ink}" stroke-width="0.08"/>`
      + `<path d="M0.2 0.5H0.8" stroke="${palette.ink}" stroke-width="0.05"/>`
      + `</g>`;
    if (d.outside) {
      if (!inside) {
        inside = new Set<string>();
        for (const r of level.rooms) for (const p of shapeCells(r.shape)) inside.add(pointKey(p));
        for (const c of level.corridors) for (const p of c.cells) inside.add(pointKey(p));
      }
      const { dx, dy } = inwardOf(d, inside);
      const cx = 0.5 - dx, cy = 0.5 - dy; // centre de la case extérieure
      const angle = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
      body += `<g class="entry-arrow" transform="translate(${f(cx)} ${f(cy)}) rotate(${angle})" fill="${palette.ink}" stroke="${palette.paper}" stroke-width="0.07" stroke-linejoin="round">`
        + `<path d="M-0.4 -0.08H0.05V-0.28L0.42 0L0.05 0.28V0.08H-0.4z"/></g>`;
    }
    out += `<g class="${d.outside ? 'door door-outside' : 'door'}" transform="translate(${d.at.x} ${d.at.y})">${body}</g>`;
  }
  return out;
}
