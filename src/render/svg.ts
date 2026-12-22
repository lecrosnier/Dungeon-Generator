import type { Rect } from '../core/geometry';
import type { Level } from '../core/model';
import { applyDoorRetouches, NO_RETOUCHES, type Retouches } from '../core/retouches';
import { roomNames } from '../decor/names';
import { Rng } from '../core/rng';
import { LABEL_FONT_FAMILY, LABEL_FONT_TTF_BASE64 } from './fontData';
import { f } from './fmt';
import { buildGeometry } from './geometry';
import type { RenderOptions } from './options';
import { barricadesSvg } from './parts/barricade';
import { decorSvg } from './parts/decor';
import { doorsSvg } from './parts/doors';
import { courtGroundSvg, exteriorSvg, frameMargin } from './parts/exterior';
import { featuresSvg } from './parts/features';
import { floorPathD } from './parts/floor';
import { gridSvg } from './parts/grid';
import { labelZonesSvg, roomZonesSvg } from './parts/hits';
import { labelsSvg } from './parts/labels';
import { pillarsSvg } from './parts/pillars';
import { stairLabelsSvg, stairLayout, stairsSvg, stairZoneRooms, stairZonesSvg, type StairEnd } from './parts/stairs';
import { wallsPath } from './parts/walls';
import { zoneBoundariesSvg } from './parts/zoneBounds';
import { getStyle, type StyleContext } from './styles';

export interface RenderRequest {
  /** Montrer le réduit derrière le râtelier du magasin sur le plan MJ. */
  revealSecrets?: boolean;
  view?: Rect;
  floorFilter?: ReadonlySet<string>;
  pxPerCell?: number;
  embedFont?: boolean;
  /** Retouches du MJ (piliers, types de portes), appliquées par-dessus le plan ; aucune par défaut. */
  retouches?: Retouches;
  /**
   * Aperçu seulement (faux par défaut ; les exports ne le passent jamais) : zones de clic des salles taillées
   * (`data-room`), portes retouchables cliquables (`data-door`, emplacements de passage vides compris),
   * cartouches cliquables avec un thème (`data-label-room`) et info-bulles.
   */
  interactive?: boolean;
  /**
   * Extrémités des escaliers entre niveaux sur ce niveau (spec multi-niveaux §7, §8) ; absent ou vide : rendu d'un
   * niveau seul, inchangé. Une zone partagée (colimaçon d'un niveau du milieu de tour) est dessinée une fois.
   */
  stairs?: readonly StairEnd[];
  /**
   * Cadre dessiné imposé, qui contient celui du niveau (cadre commun des images d'un donjon à plusieurs niveaux) :
   * papier, roche, grille et sol extérieur le couvrent en entier ; absent, le cadre du niveau, comme avant.
   */
  frame?: Rect;
}

const DEFAULT_PX_PER_CELL = 26;

/**
 * Rendu SVG d'un niveau. Tout le cadre est dessiné ; `view` ne change que le viewBox,
 * de sorte qu'une page recadrée montre exactement les mêmes traits que le plan entier.
 * Les retouches (`req.retouches`) changent le type des portes retouchées et ajoutent les piliers, après le sol,
 * la grille et les débris, avant les murs ; elles ne consomment aucun tirage. Décor (5a, spec §6.4) : l'eau
 * après les limites de zone et avant les débris, les objets après les piliers et avant les barricades. Vides d'un
 * plan symétrique (`featuresSvg`) : après les limites de zone, avant l'eau. Environnement d'un bâtiment (spec
 * style symétrique §6 bis) : cadre élargi et sol extérieur (`exteriorSvg`) après la roche, avant le sol ; ses tirages
 * sont sur `fork('render').fork('exterior')`, et le souterrain ne change rien ; la cour d'un U y prend la texture de
 * l'extérieur (`courtGroundSvg`), après le sol. Escaliers entre niveaux (`req.stairs`, spec multi-niveaux §7, §8) :
 * symboles après les objets du décor (qui laissent libres leurs zones et abords), étiquettes après les numéros
 * (déplacés hors des zones s'il le faut), zones cliquables en dernier ; sans escalier, rien ne change.
 */
export function renderLevel(source: Level, seed: string, options: RenderOptions, req: RenderRequest = {}): string {
  const level = req.retouches ? applyDoorRetouches(source, req.retouches) : source;
  const geom = buildGeometry(level, req.floorFilter, req.floorFilter ? undefined : frameMargin(level, options), req.frame);
  const style = getStyle(options.style);
  const base = new Rng(seed).fork('render');
  const ctx: StyleContext = { level, geom, options, seed, rng: base.fork('layers') };
  const { palette } = style;
  const fr = geom.frame;
  const view = req.view ?? fr;
  const px = req.pxPerCell ?? DEFAULT_PX_PER_CELL;
  const stairs = req.stairs?.length ? stairLayout(level, req.stairs) : null;
  // décor du thème (5a) : ses tirages sont sur `fork('decor')`, hors des flux du rendu
  const decor = decorSvg(level, options, seed, {
    revealSecrets: req.revealSecrets ?? req.interactive,
    pillars: req.retouches?.pillars ?? [],
    functionOverrides: req.retouches?.functions ?? new Map(),
    geom,
    palette,
    style,
    floorFilter: req.floorFilter,
    stairs: stairs?.decor,
  });

  // numéros déplacés : par un escalier, puis par les travées d'une grande bibliothèque (qui évitent les escaliers)
  const moved = decor.labels.size > 0 ? new Map([...(stairs?.roomLabels ?? []), ...decor.labels]) : stairs?.roomLabels;
  // noms des fonctions, pour les info-bulles de l'aperçu (5a §7) ; vides sans thème
  const names = req.interactive
    ? roomNames(level, seed, options.theme, req.retouches ?? NO_RETOUCHES, stairs?.decor.downRooms)
    : new Map<number, string>();

  const font = req.embedFont
    ? `<style>@font-face{font-family:'${LABEL_FONT_FAMILY}';font-weight:800;src:url(data:font/ttf;base64,${LABEL_FONT_TTF_BASE64}) format('truetype');}</style>`
    : '';
  const parts = [
    font,
    `<rect class="paper" x="${fr.x}" y="${fr.y}" width="${fr.w}" height="${fr.h}" fill="${palette.paper}"/>`,
    style.layers(ctx),
    exteriorSvg(level, geom, options, palette, style, base.fork('exterior'), req.floorFilter),
    `<path class="floor" d="${floorPathD(geom)}" fill="${palette.paper}"/>`,
    // sol de la cour d'un U hors du souterrain (spec style symétrique §6 ter) : texture de l'extérieur
    courtGroundSvg(level, options, palette, base.fork('exterior'), req.floorFilter),
    gridSvg(geom, options, palette.grid),
    options.zoneBounds === 'marked'
      ? zoneBoundariesSvg(level, geom, palette.ink, req.floorFilter, true)
      : zoneBoundariesSvg(level, geom, palette.grid, req.floorFilter),
    // vides dessinés d'un plan symétrique (cage d'escalier, massif plein) ; rien pour les autres plans
    featuresSvg(level, palette, style, req.floorFilter, stairs?.cages),
    decor.water,
    style.overlay?.(ctx) ?? '',
    req.retouches ? pillarsSvg(level, req.retouches.pillars, palette, req.floorFilter) : '',
    decor.props,
    // escaliers entre niveaux : sur le décor, qui les évite, sous les murs
    stairs ? stairsSvg(stairs, palette, style, seed, req.floorFilter) : '',
    // planches des passages sous les murs, qui en cachent les bouts (3b §7.2)
    barricadesSvg(level, palette, req.floorFilter, style.wall),
    wallsPath(geom, base.fork('walls'), { ...style.wall, color: palette.ink }),
    req.interactive ? roomZonesSvg(level, req.retouches?.pillars ?? [], names, stairs ? stairZoneRooms(level, req.stairs!) : undefined) : '',
    doorsSvg(level, palette, req.floorFilter, style.wall, req.interactive),
    labelsSvg(level, palette, req.floorFilter, moved),
    stairs ? stairLabelsSvg(stairs, palette, req.floorFilter) : '',
    // clic sur le numéro (5a §8) : au-dessus des cartouches et des zones de salle
    req.interactive ? labelZonesSvg(level, names, moved) : '',
    req.interactive && stairs ? stairZonesSvg(stairs) : '',
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(view.x)} ${f(view.y)} ${f(view.w)} ${f(view.h)}" width="${f(view.w * px)}" height="${f(view.h * px)}">`
    + parts.filter(Boolean).join('\n') + '</svg>';
}
