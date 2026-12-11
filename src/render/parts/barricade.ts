import { pointKey, type Point } from '../../core/geometry';
import type { Door, Level } from '../../core/model';
import { Rng } from '../../core/rng';
import type { StylePalette } from '../styles';
import { f } from '../fmt';
import type { DoorWall } from './doors';

/** Planches : centres (en travers du passage, repère d'un mur horizontal) et épaisseur, en cases. */
const PLANK_CENTERS = [0.25, 0.5, 0.75];
const PLANK_H = 0.17;

/**
 * Barricade de planches sur `cells` cases depuis `at`, le long de la ligne de porte (x si `h`, y si `v`),
 * 3b §7.2 : trois planches en travers du passage, d'une paroi à l'autre, dessinées comme des planches (aplat de
 * papier cerné d'encre, de biais et un peu tordues, clouées), pas comme le mur. Posée sous les murs : ses bouts dépassent
 * de la case jusque sous le mur (ou sous le montant de la porte voisine), sans jamais ressortir de l'autre côté
 * (marge = demi-épaisseur du mur moins son décalage maximal et le demi-trait). Irrégularités tirées d'un flux
 * propre à la case (aucun tirage de génération) : même entrée ⇒ même dessin.
 */
export function barricadeSvg(at: Point, orientation: 'h' | 'v', cells: number, palette: StylePalette, wall: DoorWall): string {
  const thin = wall.width < 0.25;
  const stroke = thin ? 0.04 : 0.06;
  const reach = Math.max(0, wall.width / 2 - wall.jitter / 2 - stroke / 2 - 0.01);
  const x0 = -reach, x1 = cells + reach;
  const rng = new Rng(`barricade:${at.x},${at.y},${orientation},${cells}`);
  // biais d'une planche sur toute sa longueur, et gauchissement des bords (styles encrés seulement)
  const tilt = thin ? 0.035 : 0.07;
  const wobble = thin ? 0 : 0.025;
  const r = (a: number) => (rng.next() * 2 - 1) * a;
  let d = '';
  let nails = '';
  // clous : un à chaque bout visible de chaque planche, et un par case intermédiaire
  const nailR = thin ? 0.03 : 0.04;
  const inset = wall.width / 2 + wall.jitter / 2 + 0.08; // au-delà du bord intérieur du mur
  const nailXs = [inset, ...Array.from({ length: cells - 1 }, (_, k) => k + 1), cells - inset];
  for (const c of PLANK_CENTERS) {
    const slope = r(tilt);
    const yc0 = c - slope / 2, yc1 = c + slope / 2;
    const h0 = PLANK_H + r(0.02), h1 = PLANK_H + r(0.02);
    const mid = (x0 + x1) / 2;
    const ymid = (yc0 + yc1) / 2;
    const top = [`${f(x0)} ${f(yc0 - h0 / 2)}`];
    const bot = [`${f(x1)} ${f(yc1 + h1 / 2)}`];
    if (wobble > 0) {
      top.push(`${f(mid)} ${f(ymid - (h0 + h1) / 4 + r(wobble))}`);
      bot.push(`${f(mid)} ${f(ymid + (h0 + h1) / 4 + r(wobble))}`);
    }
    top.push(`${f(x1)} ${f(yc1 - h1 / 2)}`);
    bot.push(`${f(x0)} ${f(yc0 + h0 / 2)}`);
    d += `M${[...top, ...bot].join('L')}Z`;
    for (const x of nailXs) nails += `<circle cx="${f(x)}" cy="${f(yc0 + (slope * (x - x0)) / (x1 - x0))}" r="${f(nailR)}"/>`;
  }
  const rot = orientation === 'h' ? '' : ' rotate(90 0.5 0.5)';
  return `<g class="barricade" data-cells="${cells}" transform="translate(${at.x} ${at.y})${rot}" fill="${palette.paper}" stroke="${palette.ink}" stroke-width="${f(stroke)}" stroke-linejoin="round">`
    + `<path d="${d}"/><g fill="${palette.ink}" stroke="none">${nails}</g></g>`;
}

/** Cases d'une porte : `Door.at` puis, pour un emplacement de passage, les suivantes le long de la ligne de porte. */
export function passageCells(d: Door): Point[] {
  const w = d.passage?.width ?? 1;
  return Array.from({ length: w }, (_, k) => (d.orientation === 'h' ? { x: d.at.x + k, y: d.at.y } : { x: d.at.x, y: d.at.y + k }));
}

/**
 * Règle unique des pages filtrées (portes, barricades, jambages) : une fermeture de passage est un tout, dessinée
 * seulement si toutes ses cases sont sur la page. En dessiner une partie montrerait des planches à la place d'une
 * porte, ou une porte sur un passage rétréci par le masque ; `roomFloorFilter` garde d'ailleurs les passages entiers.
 */
export function onPage(d: Door, filter: ReadonlySet<string> | undefined): boolean {
  return !filter || passageCells(d).every((c) => filter.has(pointKey(c)));
}

/**
 * Barricades des emplacements de passage (3b §7.2), à poser sous les murs : type `barricade` ⇒ planches sur
 * toute la largeur ; porte sur un passage de 2 cases ou plus ⇒ planches sur les cases après la première (la porte
 * occupe la première, dessinée par `doorsSvg`). Rien pour `none` ni pour une porte de salle.
 */
export function barricadesSvg(level: Level, palette: StylePalette, filter: ReadonlySet<string> | undefined, wall: DoorWall): string {
  let out = '';
  for (const d of level.doors) {
    if (!d.passage || d.kind === 'none') continue;
    if (!onPage(d, filter)) continue;
    const width = d.passage.width;
    if (d.kind === 'barricade') { out += barricadeSvg(d.at, d.orientation, width, palette, wall); continue; }
    if (width < 2) continue;
    const at = d.orientation === 'h' ? { x: d.at.x + 1, y: d.at.y } : { x: d.at.x, y: d.at.y + 1 };
    out += barricadeSvg(at, d.orientation, width - 1, palette, wall);
  }
  return out ? `<g class="barricades">${out}</g>` : '';
}
