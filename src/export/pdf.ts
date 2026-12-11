import { jsPDF } from 'jspdf';
import 'svg2pdf.js';
import type { Rect } from '../core/geometry';
import type { GenerationParams, Level } from '../core/model';
import { LABEL_FONT_FAMILY, LABEL_FONT_TTF_BASE64 } from '../render/fontData';
import { f } from '../render/fmt';
import { buildGeometry } from '../render/geometry';
import type { RenderOptions } from '../render/options';
import type { Retouches } from '../core/retouches';
import { WOVEN_FILL_DISTANCE, WOVEN_MAX_POCKET } from '../render/parts/hatching';
import { renderLevel } from '../render/svg';
import { clipPathData, rectNear } from './clip';
import {
  FOOTER_MM, MARGIN_MM, assemblyOverlay, footerText, gmPage, roomPages, tilePages,
  type PageSpec, type PaperId,
} from './pages';

export interface ExportContext {
  level: Level;
  params: GenerationParams;
  render: RenderOptions;
  /** Retouches du MJ (piliers, types de portes), dessinées dans tous les exports. */
  retouches: Retouches;
}

export type PdfKind = 'plan-mj' | 'grand-format' | 'salles';

/** Longueur et écart au dessin des traits de coupe (mm), épaisseur (mm). */
const CROP_LEN = 4;
const CROP_GAP = 1;
const CROP_WIDTH = 0.15;
const FOOTER_PT = 7;
/** Retrait du pied de page par rapport au bord gauche du dessin quand il y a des traits de coupe (mm). */
const FOOTER_INDENT = 2;
const FONT_FILE = 'montserrat-digits.ttf';

interface PdfPage {
  spec: PageSpec;
  /** Calque SVG (unités = cases) ajouté avant `</svg>`. */
  overlay?: string;
}

function planPages(kind: PdfKind, level: Level, o: { paper: PaperId; cellMm: number; maskRooms: boolean }): PdfPage[] {
  const geom = buildGeometry(level);
  switch (kind) {
    case 'plan-mj':
      return [{ spec: gmPage(geom.frame, o.paper) }];
    case 'grand-format': {
      // Case dessinée : sol, ou roche susceptible d'être hachurée (distance ≤ 2 ou petite poche fermée).
      const isDrawn = (x: number, y: number) =>
        geom.dist(x, y) <= WOVEN_FILL_DISTANCE || (geom.closedPocketSize(x, y) ?? Infinity) <= WOVEN_MAX_POCKET;
      const r = tilePages(geom.frame, o.paper, o.cellMm, isDrawn);
      const overlay = assemblyOverlay([...r.tiles, ...r.omittedTiles], r.omitted);
      return [{ spec: r.assembly, overlay }, ...r.tiles.map((spec) => ({ spec }))];
    }
    case 'salles':
      return roomPages(level, o.paper, o.cellMm, o.maskRooms).map((spec) => ({ spec }));
  }
}

/** Remplace viewBox/width/height de la balise racine : même dessin, autre cadrage. */
function withView(svg: string, view: Rect, mmPerCell: number): string {
  return svg.replace(/^<svg[^>]*>/, (tag) =>
    tag
      .replace(/viewBox="[^"]*"/, `viewBox="${f(view.x)} ${f(view.y)} ${f(view.w)} ${f(view.h)}"`)
      .replace(/width="[^"]*"/, `width="${f(view.w * mmPerCell)}"`)
      .replace(/height="[^"]*"/, `height="${f(view.h * mmPerCell)}"`),
  );
}

function orientation(spec: PageSpec): 'portrait' | 'landscape' {
  return spec.widthMm > spec.heightMm ? 'landscape' : 'portrait';
}

/**
 * Traits de coupe : prolongements des bords du dessin à chaque coin, hors du dessin, dans la marge.
 * `bottomRightLimit` : ordonnée que le trait vertical du coin bas droit ne dépasse pas (texte du pied).
 */
function cropMarks(doc: jsPDF, x: number, y: number, w: number, h: number, bottomRightLimit: number): void {
  doc.setDrawColor(0);
  doc.setLineWidth(CROP_WIDTH);
  const len = Math.min(CROP_LEN, MARGIN_MM - CROP_GAP);
  for (const [cx, sx] of [[x, -1], [x + w, 1]] as const) {
    doc.line(cx + sx * CROP_GAP, y, cx + sx * (CROP_GAP + len), y);
    doc.line(cx + sx * CROP_GAP, y + h, cx + sx * (CROP_GAP + len), y + h);
    doc.line(cx, y - CROP_GAP, cx, y - CROP_GAP - len);
    const end = Math.min(y + h + CROP_GAP + len, sx > 0 ? bottomRightLimit : Infinity);
    if (end > y + h + CROP_GAP + 0.5) doc.line(cx, y + h + CROP_GAP, cx, end);
  }
}

/** Marge de la découpe préalable (cases) : couvre largeur des traits et décalages des murs. */
const PRECLIP_MARGIN = 1;

/**
 * Retire du SVG d'une page ce qui est entièrement hors de `view` (le PDF reste identique à l'œil,
 * mais chaque page ne porte plus le plan entier). Les éléments sous un `transform` sont laissés.
 */
function preclip(svg: Element, view: Rect): void {
  for (const el of Array.from(svg.querySelectorAll('path, circle, rect'))) {
    if (el.closest('[transform]')) continue;
    const num = (a: string) => Number(el.getAttribute(a) ?? 'NaN');
    if (el.tagName === 'path') {
      const d = el.getAttribute('d') ?? '';
      const clipped = clipPathData(d, view, PRECLIP_MARGIN);
      if (clipped === '') el.remove();
      else if (clipped !== d) el.setAttribute('d', clipped);
      continue;
    }
    const r = el.tagName === 'circle'
      ? { x: num('cx') - num('r'), y: num('cy') - num('r'), w: 2 * num('r'), h: 2 * num('r') }
      : { x: num('x'), y: num('y'), w: num('width'), h: num('height') };
    if ([r.x, r.y, r.w, r.h].every(Number.isFinite) && !rectNear(r, view, PRECLIP_MARGIN)) el.remove();
  }
}

/** svg2pdf ignore `dominant-baseline` mais lit `alignment-baseline` : on recopie la valeur. */
function mapBaselines(svg: Element): void {
  for (const el of Array.from(svg.querySelectorAll('[dominant-baseline]'))) {
    if (!el.hasAttribute('alignment-baseline')) el.setAttribute('alignment-baseline', el.getAttribute('dominant-baseline')!);
  }
}

const nextTick = () => new Promise<void>((r) => setTimeout(r));

export async function exportPdf(
  kind: PdfKind,
  ctx: ExportContext,
  o: { paper: PaperId; cellMm: number; maskRooms: boolean },
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  const { level, params, render, retouches } = ctx;
  const planned = planPages(kind, level, o);
  // Niveau sans salle : une page de plan (vide) plutôt qu'un document sans page.
  const pages = planned.length > 0 ? planned : [{ spec: gmPage(buildGeometry(level).frame, o.paper) }];
  const first = pages[0]!.spec;
  const doc = new jsPDF({ unit: 'mm', compress: true, format: [first.widthMm, first.heightMm], orientation: orientation(first) });
  doc.addFileToVFS(FONT_FILE, LABEL_FONT_TTF_BASE64);
  doc.addFont(FONT_FILE, LABEL_FONT_FAMILY, 'normal', 800);

  // Rendu complet une seule fois ; les pages sans filtre n'en changent que le cadrage.
  let full: string | undefined;
  const parser = new DOMParser();
  onProgress?.(0, pages.length);
  for (const [i, { spec, overlay }] of pages.entries()) {
    if (i > 0) doc.addPage([spec.widthMm, spec.heightMm], orientation(spec));
    let svg = spec.floorFilter
      ? renderLevel(level, params.seed, render, { view: spec.view, floorFilter: spec.floorFilter, retouches })
      : withView((full ??= renderLevel(level, params.seed, render, { retouches })), spec.view, spec.mmPerCell);
    if (overlay) svg = svg.replace(/<\/svg>$/, `${overlay}</svg>`);
    const el = parser.parseFromString(svg, 'image/svg+xml').documentElement;
    preclip(el, spec.view);
    mapBaselines(el);
    const w = spec.view.w * spec.mmPerCell;
    const h = spec.view.h * spec.mmPerCell;
    if (w > 0 && h > 0) await doc.svg(el, { x: spec.drawXmm, y: spec.drawYmm, width: w, height: h });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(FOOTER_PT);
    doc.setTextColor(60);
    const text = footerText(params, spec.label, i + 1, pages.length);
    // Avec traits de coupe, le texte commence après le trait vertical du coin bas gauche.
    const textX = spec.cropMarks ? spec.drawXmm + FOOTER_INDENT : MARGIN_MM;
    const textY = spec.heightMm - MARGIN_MM - FOOTER_MM / 2;
    doc.text(text, textX, textY, { baseline: 'middle' });
    if (spec.cropMarks) {
      const textTop = textY - FOOTER_MM / 2;
      const reachesRight = textX + doc.getTextWidth(text) >= spec.drawXmm + w - FOOTER_INDENT / 2;
      cropMarks(doc, spec.drawXmm, spec.drawYmm, w, h, reachesRight ? textTop : Infinity);
    }
    onProgress?.(i + 1, pages.length);
    await nextTick();
  }
  return doc.output('blob');
}
