import { jsPDF } from 'jspdf';
import 'svg2pdf.js';
import type { Rect } from '../core/geometry';
import type { GenerationParams, Level } from '../core/model';
import { LABEL_FONT_FAMILY, LABEL_FONT_TTF_BASE64 } from '../render/fontData';
import { f } from '../render/fmt';
import { buildGeometry } from '../render/geometry';
import { exteriorDecorCells, frameMargin } from '../render/parts/exterior';
import type { RenderOptions } from '../render/options';
import type { Retouches } from '../core/retouches';
import { WOVEN_FILL_DISTANCE, WOVEN_MAX_POCKET } from '../render/parts/hatching';
import { renderLevel } from '../render/svg';
import { t } from '../i18n';
import { applyDoorRetouches } from '../core/retouches';
import { secretStores } from '../decor/secretStores';
import { roomNames } from '../decor/names';
import { levelName } from '../core/stack';
import { downStairRooms, stairLayout, type StairEnd } from '../render/parts/stairs';
import { legendPage } from './legend';
import { clipPathData, rectNear } from './clip';
import {
  FOOTER_MM, MARGIN_MM, assemblyOverlay, footerText, gmPage, roomPages, tilePages, toLatin1,
  type PageSpec, type PaperId,
} from './pages';

/** Un niveau à exporter : son plan généré, ses réglages, son rendu (options communes et son ambiance). */
export interface ExportLevel {
  floor: number;
  level: Level;
  params: GenerationParams;
  render: RenderOptions;
  /** Retouches du MJ (piliers, types de portes), dessinées dans tous les exports. */
  retouches: Retouches;
  /** Extrémités des escaliers sur ce niveau (vide pour un donjon à un seul niveau). */
  stairs: readonly StairEnd[];
}

/**
 * Donjon à exporter (spec multi-niveaux §11) : tous ses niveaux, du plus haut au plus bas (le rendu de chacun porte
 * les options communes). Avec un seul niveau, chaque export est celui d'avant les multi-niveaux.
 */
export interface ExportContext {
  levels: ExportLevel[];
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

export interface PdfPage {
  /** Niveau dessiné (ou décrit, pour une légende) sur la page. */
  src: ExportLevel;
  spec: PageSpec;
  /** Nom du niveau dans le pied de page (plusieurs niveaux seulement). */
  footerLevel?: string;
  /** Calque SVG (unités = cases) ajouté avant `</svg>`. */
  overlay?: string;
  /** Page de texte seule (légende) : pas de dessin. */
  legend?: { title: string; lines: string[] };
}

type PdfOptions = { paper: PaperId; cellMm: number; maskRooms: boolean };

/** Noms des salles d'un niveau, avec la même préférence d'escalier que le décor rendu (spec multi-niveaux §6.2). */
function levelNames(e: ExportLevel): ReadonlyMap<number, string> {
  return roomNames(e.level, e.params.seed, e.render.theme, e.retouches, downStairRooms(e.level, e.stairs));
}

/** Pages de dessin d'un niveau, et sa page Légende pour le Plan MJ (avec un thème, ou toujours pour plusieurs niveaux). */
function levelPages(
  kind: PdfKind,
  e: ExportLevel,
  o: PdfOptions,
  multi: boolean,
): { pages: PdfPage[]; legend?: PdfPage } {
  const { level, render } = e;
  const names = levelNames(e);
  const name = levelName(e.floor);
  const footerLevel = multi ? name : undefined;
  const page = (p: Omit<PdfPage, 'src' | 'footerLevel'>): PdfPage => ({ src: e, ...p, ...(footerLevel ? { footerLevel } : {}) });
  // cadre élargi pour le sol extérieur d'un bâtiment, comme le rendu
  const annexes = kind === 'plan-mj' && render.theme === 'flotilla' && render.decor
    ? secretStores(applyDoorRetouches(level, e.retouches), e.params.seed, render, e.retouches,
      e.stairs.length ? stairLayout(level, e.stairs).decor : undefined)
    : undefined;
  const drawn = annexes?.level ?? level;
  const geom = buildGeometry(drawn, undefined, frameMargin(drawn, render));
  switch (kind) {
    case 'plan-mj': {
      const themeTitle = render.theme === 'none' ? undefined : t(`theme.${render.theme}`);
      // plusieurs niveaux : une légende par niveau, même sans thème (ses escaliers) ; titre précédé du niveau
      const title = multi ? (themeTitle ? t('page.levelLegend', { level: name, title: themeTitle }) : name) : themeTitle;
      const gmNames = new Map(names);
      for (const { store } of annexes?.stores ?? []) gmNames.set(store.id, t('function.flotilla.secret-store'));
      const legend = title === undefined ? undefined : page(legendPage(drawn, o.paper, gmNames, title, e.stairs));
      return { pages: [page({ spec: gmPage(geom.frame, o.paper) })], legend };
    }
    case 'grand-format': {
      // Case dessinée : sol, roche susceptible d'être hachurée (distance ≤ 2 ou petite poche fermée), ou décor extérieur.
      const decor = exteriorDecorCells(level, geom, render, e.params.seed);
      const isDrawn = (x: number, y: number) =>
        geom.dist(x, y) <= WOVEN_FILL_DISTANCE || (geom.closedPocketSize(x, y) ?? Infinity) <= WOVEN_MAX_POCKET
        || decor.has(`${x},${y}`);
      const r = tilePages(geom.frame, o.paper, o.cellMm, isDrawn);
      const overlay = assemblyOverlay([...r.tiles, ...r.omittedTiles], r.omitted);
      return { pages: [page({ spec: r.assembly, overlay }), ...r.tiles.map((spec) => page({ spec }))] };
    }
    case 'salles':
      // titre « Sous-sol 1 — 3. Caserne » ; le pied porte le niveau comme sur toutes les pages
      return { pages: roomPages(level, o.paper, o.cellMm, o.maskRooms, names, multi ? name : undefined).map((spec) => page({ spec })) };
  }
}

/**
 * Pages du PDF, du plus haut niveau au plus bas (spec multi-niveaux §11) : Plan MJ, une page de plan par niveau puis
 * une Légende par niveau ; grand format, l'assemblage puis les tuiles de chaque niveau à la suite ; salles, celles de
 * chaque niveau à la suite. Aucune page (aucune salle) : une page de plan vide plutôt qu'un document sans page.
 */
export function pdfPages(kind: PdfKind, ctx: ExportContext, o: PdfOptions): PdfPage[] {
  const multi = ctx.levels.length > 1;
  const per = ctx.levels.map((e) => levelPages(kind, e, o, multi));
  const pages = [...per.flatMap((p) => p.pages), ...per.flatMap((p) => (p.legend ? [p.legend] : []))];
  if (pages.length > 0) return pages;
  const e = ctx.levels[0]!;
  return [{ src: e, spec: gmPage(buildGeometry(e.level).frame, o.paper) }];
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

const LEGEND_TITLE_PT = 18;
const LEGEND_PT = 12;
const LEGEND_LINE_MM = 7;

/** Légende : titre, puis les lignes sur une colonne, ou deux si elles ne tiennent pas en hauteur. */
function drawLegend(doc: jsPDF, spec: PageSpec, legend: { title: string; lines: string[] }): void {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(LEGEND_TITLE_PT);
  doc.setTextColor(0);
  const top = MARGIN_MM + 10;
  doc.text(toLatin1(legend.title), MARGIN_MM, top);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(LEGEND_PT);
  const startY = top + 12;
  const perColumn = Math.max(1, Math.floor((spec.heightMm - MARGIN_MM - FOOTER_MM - startY) / LEGEND_LINE_MM));
  const columns = legend.lines.length > perColumn ? 2 : 1;
  const rows = Math.ceil(legend.lines.length / columns);
  const colW = (spec.widthMm - 2 * MARGIN_MM) / columns;
  legend.lines.forEach((line, k) => {
    const col = Math.floor(k / rows);
    legendLine(doc, line, MARGIN_MM + col * colW, startY + (k % rows) * LEGEND_LINE_MM);
  });
}

/** Triangle d'une ligne d'escalier : largeur et hauteur, marge de chaque côté (em). */
const TRI_W = 0.6;
const TRI_H = 0.55;
const TRI_PAD = 0.12;
const PT_MM = 25.4 / 72;

/**
 * Ligne de légende ; la flèche d'une ligne d'escalier (« A▼ vers Sous-sol 1 ») est hors de Latin-1 et des polices de
 * base du PDF : elle est dessinée en triangle plein, comme sur le plan, entre les deux morceaux du texte.
 */
function legendLine(doc: jsPDF, line: string, x: number, y: number): void {
  const m = /^(.*?)([▼▲])(.*)$/u.exec(line);
  if (!m) {
    doc.text(toLatin1(line), x, y);
    return;
  }
  const before = toLatin1(m[1]!);
  doc.text(before, x, y);
  const em = LEGEND_PT * PT_MM;
  const x0 = x + doc.getTextWidth(before) + TRI_PAD * em;
  const x1 = x0 + TRI_W * em;
  const top = y - (TRI_H + 0.05) * em;
  const bottom = y - 0.05 * em;
  doc.setFillColor(0, 0, 0);
  if (m[2] === '▼') doc.triangle(x0, top, x1, top, (x0 + x1) / 2, bottom, 'F');
  else doc.triangle(x0, bottom, x1, bottom, (x0 + x1) / 2, top, 'F');
  doc.text(toLatin1(m[3]!), x1 + TRI_PAD * em, y);
}

function drawFooter(doc: jsPDF, params: GenerationParams, spec: PageSpec, i: number, total: number, level?: string): void {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(FOOTER_PT);
  doc.setTextColor(60);
  doc.text(footerText(params, spec.label, i + 1, total, level), MARGIN_MM, spec.heightMm - MARGIN_MM - FOOTER_MM / 2, { baseline: 'middle' });
}

export async function exportPdf(
  kind: PdfKind,
  ctx: ExportContext,
  o: { paper: PaperId; cellMm: number; maskRooms: boolean },
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  const pages = pdfPages(kind, ctx, o);
  const first = pages[0]!.spec;
  const doc = new jsPDF({ unit: 'mm', compress: true, format: [first.widthMm, first.heightMm], orientation: orientation(first) });
  doc.addFileToVFS(FONT_FILE, LABEL_FONT_TTF_BASE64);
  doc.addFont(FONT_FILE, LABEL_FONT_FAMILY, 'normal', 800);

  // Rendu complet de chaque niveau une seule fois ; les pages sans filtre n'en changent que le cadrage.
  const full = new Map<ExportLevel, string>();
  const parser = new DOMParser();
  onProgress?.(0, pages.length);
  for (const [i, { src, spec, overlay, legend, footerLevel }] of pages.entries()) {
    const { level, params, render, retouches, stairs } = src;
    if (i > 0) doc.addPage([spec.widthMm, spec.heightMm], orientation(spec));
    if (legend) {
      drawLegend(doc, spec, legend);
      drawFooter(doc, params, spec, i, pages.length, footerLevel);
      onProgress?.(i + 1, pages.length);
      await nextTick();
      continue;
    }
    let svg: string;
    if (spec.floorFilter) {
      svg = renderLevel(level, params.seed, render, { view: spec.view, floorFilter: spec.floorFilter, retouches, stairs });
    } else {
      if (!full.has(src)) full.set(src, renderLevel(level, params.seed, render, { retouches, stairs, revealSecrets: kind === 'plan-mj' }));
      svg = withView(full.get(src)!, spec.view, spec.mmPerCell);
    }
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
    const text = footerText(params, spec.label, i + 1, pages.length, footerLevel);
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
