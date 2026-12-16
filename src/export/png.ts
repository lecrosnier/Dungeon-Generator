import type { Rect } from '../core/geometry';
import { commonFrame, levelImageSvg, type LevelFile } from './levels';
import type { ExportContext } from './pdf';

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
