import type { RenderGeometry } from '../geometry';
import type { RenderOptions } from '../options';
import { f } from '../fmt';
import { floorPathD } from './floor';

const HEX_R = 1 / Math.sqrt(3); // côtés plats distants de 1 case

function hexPathD(frame: { x: number; y: number; w: number; h: number }): string {
  const w = Math.sqrt(3) * HEX_R; // = 1
  const rowH = 1.5 * HEX_R;
  const rows0 = Math.floor(frame.y / rowH) - 1, rows1 = Math.ceil((frame.y + frame.h) / rowH) + 1;
  let d = '';
  for (let row = rows0; row <= rows1; row++) {
    const off = Math.abs(row) % 2 ? w / 2 : 0;
    const c0 = Math.floor((frame.x - off) / w) - 1, c1 = Math.ceil((frame.x + frame.w - off) / w) + 1;
    for (let col = c0; col <= c1; col++) {
      const cx = col * w + off, cy = row * rowH;
      // trois côtés par hexagone : chaque arête est tracée une seule fois
      d += 'M' + [0, 1, 2, 3].map((i) => {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        return `${f(cx + HEX_R * Math.cos(a))} ${f(cy + HEX_R * Math.sin(a))}`;
      }).join('L');
    }
  }
  return d;
}

/** Grille limitée au sol (découpe). Hex : origine (0,0) du niveau. */
export function gridSvg(geom: RenderGeometry, o: RenderOptions, color: string): string {
  if (o.grid === 'none' || geom.floorCells.length === 0) return '';
  const { x, y, w, h } = geom.frame;
  let d = '';
  if (o.grid === 'square') {
    for (let i = x; i <= x + w; i++) d += `M${i} ${y}V${y + h}`;
    for (let j = y; j <= y + h; j++) d += `M${x} ${j}H${x + w}`;
  } else {
    d = hexPathD(geom.frame);
  }
  const style = o.gridLine === 'dots'
    ? `stroke-width="0.05" stroke-dasharray="0.01 0.2" stroke-linecap="round"`
    : `stroke-width="0.035" stroke-dasharray="0.35 0.15" stroke-opacity="0.7"`;
  return `<clipPath id="grid-clip"><path d="${floorPathD(geom)}"/></clipPath>`
    + `<path class="grid" d="${d}" clip-path="url(#grid-clip)" fill="none" stroke="${color}" ${style}/>`;
}
