import type { Level } from '../core/model';
import type { Retouches } from '../core/retouches';
import { assignFunctions } from '../decor/assign';
import { t } from '../i18n';
import { MARGIN_MM, PAPERS, type PageSpec, type PaperId } from './pages';
import type { ThemeId } from '../decor/ids';
import { functionName, getTheme } from '../decor/themes';

/** Nom de la fonction de chaque salle (tirage + retouches) ; vide sans thème. Calculé une fois par export. */
export function roomNames(
  level: Level,
  seed: string,
  theme: ThemeId | 'none',
  retouches: Retouches,
): ReadonlyMap<number, string> {
  const out = new Map<number, string>();
  if (theme === 'none') return out;
  const fns = assignFunctions(level, getTheme(theme), seed, retouches.functions);
  for (const [id, fn] of fns) out.set(id, functionName(theme, fn));
  return out;
}

/** Lignes de la légende, dans l'ordre des numéros : « 1. Salle des gardes ». */
export function legendLines(level: Level, names: ReadonlyMap<number, string>): string[] {
  return [...level.rooms]
    .sort((a, b) => a.id - b.id)
    .filter((r) => names.has(r.id))
    .map((r) => `${r.id}. ${names.get(r.id)!}`);
}

/** Page « Légende » (portrait, texte seul) ajoutée après le plan MJ quand un thème est choisi. */
export function legendPage(
  level: Level,
  paper: PaperId,
  names: ReadonlyMap<number, string>,
  title: string,
): { spec: PageSpec; legend: { title: string; lines: string[] } } {
  const { w, h } = PAPERS[paper];
  const spec: PageSpec = {
    widthMm: w, heightMm: h, view: { x: 0, y: 0, w: 0, h: 0 }, mmPerCell: 1,
    drawXmm: MARGIN_MM, drawYmm: MARGIN_MM, label: t('page.legend'), cropMarks: false,
  };
  return { spec, legend: { title, lines: legendLines(level, names) } };
}
