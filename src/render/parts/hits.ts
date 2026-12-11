import type { Level, Room } from '../../core/model';
import { shapeCells, shapeOutline } from '../../core/shapes';
import { t } from '../../i18n';
import { f } from '../fmt';
import { roomHasPillars } from './pillars';

/** Tracé de la vraie forme d'une salle (cercle, octogone, L, croix, rectangle). */
function outlineD(room: Room): string {
  const o = shapeOutline(room.shape);
  if (o.kind === 'circle') {
    const r = f(o.r);
    return `M${f(o.cx - o.r)} ${f(o.cy)}A${r} ${r} 0 1 0 ${f(o.cx + o.r)} ${f(o.cy)}A${r} ${r} 0 1 0 ${f(o.cx - o.r)} ${f(o.cy)}Z`;
  }
  // grotte : union de ses cases (le contour organique dessiné viendra avec le rendu des grottes)
  if (o.kind === 'organic') return shapeCells(room.shape).map((c) => `M${c.x} ${c.y}h1v1h-1Z`).join('');
  return o.points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${f(x)} ${f(y)}`).join('') + 'Z';
}

/**
 * Zones de clic des salles, pour l'aperçu seulement (`interactive`) : la forme de chaque salle, remplissage
 * transparent, `data-room` et info-bulle selon l'état des piliers (§6).
 */
export function roomZonesSvg(level: Level, pillars: readonly number[]): string {
  const zones = level.rooms.map((room) => {
    // sans pilier possible (englobant < 5×5 ou forme trop étroite) : aucune invite, comme une petite salle
    const ok = roomHasPillars(room, level);
    const tip = !ok ? t('tooltip.roomTooSmall') : pillars.includes(room.id) ? t('tooltip.removePillars') : t('tooltip.addPillars');
    const cls = ok ? 'room-zone' : 'room-zone room-zone-small';
    return `<path class="${cls}" data-room="${room.id}" d="${outlineD(room)}"><title>${tip}</title></path>`;
  });
  return `<g class="room-zones" fill="transparent">${zones.join('')}</g>`;
}
