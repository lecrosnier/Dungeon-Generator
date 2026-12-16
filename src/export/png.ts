import type { Rect } from '../core/geometry';
import { buildGeometry } from '../render/geometry';
import { frameMargin } from '../render/parts/exterior';
import { renderLevel } from '../render/svg';
import type { RenderOptions } from '../render/options';
import type { ExportContext, ExportLevel } from './pdf';

/** Limites prudentes des canvas (Chrome) : côté et surface en pixels. */
export const MAX_CANVAS_SIDE = 16384, MAX_CANVAS_AREA = 268_435_456;

/** Image trop grande pour un canvas : l'interface affiche un message français dédié. */
export class CanvasTooLargeError extends Error {
  constructor(public readonly width: number, public readonly height: number) {
    super(`Canvas too large: ${width}×${height}`);
    this.name = 'CanvasTooLargeError';
  }
}

/** Le navigateur n'a pas pu charger le SVG comme image : message français dédié dans l'interface. */
export class ImageLoadError extends Error {
  constructor() {
    super('SVG image failed to load');
    this.name = 'ImageLoadError';
  }
}

export function pngSize(frame: Rect, pxPerCell: number): { width: number; height: number } {
  return { width: Math.round(frame.w * pxPerCell), height: Math.round(frame.h * pxPerCell) };
}

/** Lève `CanvasTooLargeError` si l'image est vide ou dépasse les limites du navigateur. */
export function checkPngSize({ width, height }: { width: number; height: number }): void {
  if (width < 1 || height < 1 || width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE || width * height > MAX_CANVAS_AREA) {
    throw new CanvasTooLargeError(width, height);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new ImageLoadError());
    img.src = url;
  });
}

/** Cadre complet d'un niveau, élargi pour le sol extérieur d'un bâtiment, comme le rendu. */
function levelFrame(e: ExportLevel): Rect {
  return buildGeometry(e.level, undefined, frameMargin(e.level, e.render)).frame;
}

/**
 * Cadre commun des images d'un donjon (spec multi-niveaux §11) : le rectangle qui englobe tous les niveaux dans le
 * repère commun ; avec un seul niveau, son cadre.
 */
export function commonFrame(ctx: ExportContext): Rect {
  const frames = ctx.levels.map(levelFrame);
  const x0 = Math.min(...frames.map((r) => r.x)), y0 = Math.min(...frames.map((r) => r.y));
  const x1 = Math.max(...frames.map((r) => r.x + r.w)), y1 = Math.max(...frames.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** SVG d'un niveau sur le cadre `view`, police des numéros embarquée (images et plan vectoriel). */
export function levelImageSvg(e: ExportLevel, view: Rect, pxPerCell: number, render: RenderOptions = e.render): string {
  return renderLevel(e.level, e.params.seed, render, { view, pxPerCell, embedFont: true, retouches: e.retouches, stairs: e.stairs });
}

/** Un fichier par niveau, du plus haut au plus bas. */
export interface LevelFile {
  floor: number;
  blob: Blob;
}

/**
 * Une image PNG par niveau, fond blanc, police des numéros embarquée ; toutes sur le cadre commun (`commonFrame`) :
 * même taille en pixels et même origine, elles se superposent exactement dans une table virtuelle.
 */
export async function exportPng(ctx: ExportContext, o: { pxPerCell: number; grid: boolean }): Promise<LevelFile[]> {
  const frame = commonFrame(ctx);
  const size = pngSize(frame, o.pxPerCell);
  checkPngSize(size);
  const out: LevelFile[] = [];
  for (const e of ctx.levels) {
    const render = o.grid ? e.render : { ...e.render, grid: 'none' as const };
    out.push({ floor: e.floor, blob: await svgToPng(levelImageSvg(e, frame, o.pxPerCell, render), size) });
  }
  return out;
}

async function svgToPng(svg: string, size: { width: number; height: number }): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const g = canvas.getContext('2d');
    if (!g) throw new CanvasTooLargeError(size.width, size.height);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, size.width, size.height);
    g.drawImage(img, 0, 0, size.width, size.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new CanvasTooLargeError(size.width, size.height))), 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
