import type { Rect } from '../../core/geometry';
import type { Level, Room } from '../../core/model';
import { shapeCells, shapeOutline } from '../../core/shapes';
import { t } from '../../i18n';
import { f } from '../fmt';
import { labelRect } from './labels';
import { roomHasPillars } from './pillars';

/** Tracé de la vraie forme d'une salle (cercle, octogone, L, croix, rectangle). */
function outlineD(room: Room): string {
  const o = shapeOutline(room.shape);
  if (o.kind === 'circle') {
    const r = f(o.r);
    return `M${f(o.cx - o.r)} ${f(o.cy)}A${r} ${r} 0 1 0 ${f(o.cx + o.r)} ${f(o.cy)}A${r} ${r} 0 1 0 ${f(o.cx - o.r)} ${f(o.cy)}Z`;
  }
  // grotte (jamais appelée : pas de zone de clic de grotte) : union de ses cases
  if (o.kind === 'organic') return shapeCells(room.shape).map((c) => `M${c.x} ${c.y}h1v1h-1Z`).join('');
  return o.points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${f(x)} ${f(y)}`).join('') + 'Z';
}

/**
 * Zones de clic des salles, pour l'aperçu seulement (`interactive`) : la forme de chaque salle, remplissage
 * transparent, `data-room` et info-bulle selon l'état des piliers (§6). Grottes et zones de caverne : aucune
 * zone (piliers jamais proposés, 3b §6), donc ni curseur ni info-bulle « trop petite » trompeuse. Avec un thème
 * (`names` non vide), l'info-bulle commence par « 3. Armurerie — » (5a §7). `stairRooms` : salles qui contiennent une
 * zone d'escalier (multi-niveaux) : on ne peut qu'y retirer des piliers, jamais en ajouter.
 */
export function roomZonesSvg(
  level: Level, pillars: readonly number[], names: ReadonlyMap<number, string> = new Map(), stairRooms: ReadonlySet<number> = new Set(),
): string {
  const zones = level.rooms.filter((room) => room.shape.kind !== 'cave').map((room) => {
    // sans pilier possible (englobant < 5×5 ou forme trop étroite) : aucune invite, comme une petite salle
    const has = pillars.includes(room.id);
    const stair = stairRooms.has(room.id) && !has;
    const ok = roomHasPillars(room, level) && !stair;
    const action = stair ? t('tooltip.stairNoPillars') : !ok ? t('tooltip.roomTooSmall') : has ? t('tooltip.removePillars') : t('tooltip.addPillars');
    const name = names.get(room.id);
    const tip = name === undefined ? action : t('tooltip.roomNamed', { n: room.id, name, action });
    const cls = ok ? 'room-zone' : 'room-zone room-zone-small';
    return `<path class="${cls}" data-room="${room.id}" d="${outlineD(room)}"><title>${tip}</title></path>`;
  });
  return `<g class="room-zones" fill="transparent">${zones.join('')}</g>`;
}

/**
 * Zones de clic des cartouches (5a §8), pour l'aperçu avec un thème : un rectangle transparent par numéro
 * (`labelRect`), `data-label-room` et info-bulle « 3. Armurerie — cliquer pour changer ». Grottes et zones de
 * caverne comprises, galeries, cour d'un U et cages d'escalier exclues. Dessinées après `roomZonesSvg`, pour que le clic sur le numéro l'emporte.
 * `moved` : numéros déplacés par un escalier.
 */
export function labelZonesSvg(level: Level, names: ReadonlyMap<number, string>, moved?: ReadonlyMap<number, Rect>): string {
  // galeries, cour d'un U et cages d'escalier : nommées, mais sans fonction ni menu
  const zones = level.rooms.filter((room) => names.has(room.id) && !room.gallery && !room.court && !room.stairs).map((room) => {
    const r = moved?.get(room.id) ?? labelRect(room);
    const tip = t('tooltip.function', { n: room.id, name: names.get(room.id)! });
    return `<rect class="label-zone" data-label-room="${room.id}" x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}"><title>${tip}</title></rect>`;
  });
  return zones.length ? `<g class="label-zones" fill="transparent">${zones.join('')}</g>` : '';
}
