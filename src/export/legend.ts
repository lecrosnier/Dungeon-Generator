import type { Level } from '../core/model';
import { levelName } from '../core/stack';
import { t } from '../i18n';
import { stairTag, type StairEnd } from '../render/parts/stairs';
import { MARGIN_MM, PAPERS, type PageSpec, type PaperId } from './pages';

/** Lignes de la légende, dans l'ordre des numéros : « 1. Salle des gardes ». */
export function legendLines(level: Level, names: ReadonlyMap<number, string>): string[] {
  return [...level.rooms]
    .sort((a, b) => a.id - b.id)
    .filter((r) => names.has(r.id))
    .map((r) => `${r.id}. ${names.get(r.id)!}`);
}

/** Lignes des escaliers d'un niveau (spec multi-niveaux §8), par lettre : « A▼ vers Sous-sol 1 », « A▲ vers Rez-de-chaussée ». */
export function stairLegendLines(stairs: readonly StairEnd[]): string[] {
  return [...stairs]
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((end) => t('legend.stair', { tag: stairTag(end), level: levelName(end.target) }));
}

/**
 * Page « Légende » (portrait, texte seul) : après le plan MJ quand un thème est choisi ; pour chaque niveau d'un
 * donjon à plusieurs niveaux, avec ses escaliers (`stairs`) après les salles.
 */
export function legendPage(
  level: Level,
  paper: PaperId,
  names: ReadonlyMap<number, string>,
  title: string,
  stairs: readonly StairEnd[] = [],
): { spec: PageSpec; legend: { title: string; lines: string[] } } {
  const { w, h } = PAPERS[paper];
  const spec: PageSpec = {
    widthMm: w, heightMm: h, view: { x: 0, y: 0, w: 0, h: 0 }, mmPerCell: 1,
    drawXmm: MARGIN_MM, drawYmm: MARGIN_MM, label: t('page.legend'), cropMarks: false,
  };
  return { spec, legend: { title, lines: [...legendLines(level, names), ...stairLegendLines(stairs)] } };
}
