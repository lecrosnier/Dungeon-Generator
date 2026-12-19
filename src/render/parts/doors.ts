import { pointKey } from '../../core/geometry';
import { shapeCells } from '../../core/shapes';
import type { Door, DoorKind, Level } from '../../core/model';
import type { StylePalette } from '../styles';
import { f } from '../fmt';
import { onPage } from './barricade';
import { t } from '../../i18n';
import { isRetouchable } from '../../core/retouches';

/** Côté « dedans » d'une porte : le voisin perpendiculaire au mur qui est une salle ou un couloir. */
function inwardOf(door: Door, inside: ReadonlySet<string>): { dx: number; dy: number } {
  const cands = door.orientation === 'h'
    ? [{ dx: 0, dy: 1 }, { dx: 0, dy: -1 }]
    : [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }];
  for (const c of cands) {
    if (inside.has(pointKey({ x: door.at.x + c.dx, y: door.at.y + c.dy }))
      && !inside.has(pointKey({ x: door.at.x - c.dx, y: door.at.y - c.dy }))) return c;
  }
  return cands[0]!;
}

/** Tracé du « S » des portes secrètes, centré sur (0,5 ; 0,5) : un tracé, pour ne dépendre d'aucune police. */
const S_PATH = 'M0.66 0.3C0.6 0.2 0.35 0.2 0.35 0.36C0.35 0.52 0.65 0.47 0.65 0.64C0.65 0.81 0.39 0.81 0.33 0.7';

/** Murs du style : épaisseur et amplitude du décalage des sommets (en cases). */
export interface DoorWall { width: number; jitter: number }

/**
 * Dessin d'une porte dans le repère d'un mur horizontal (`rotated`, tourné de 90° pour un mur vertical) et
 * marque par-dessus (`upright` : serrure, « S ») ; `under` passe sous le dessin du mur (halo du « S » en murs
 * fins). La serrure reste droite ; le « S » tourne avec le mur. Selon son type (§7.1).
 */
function doorParts(
  kind: DoorKind,
  palette: StylePalette,
  wall: DoorWall,
): { under: string; rotated: string; upright: string } {
  const { ink, paper } = palette;
  // Bord intérieur du mur (épaisseur / 2 + décalage maximal) : ce qui est en deçà disparaît sous les murs épais.
  const inner = wall.width / 2 + wall.jitter;
  // Murs fins (Sobre, Plan bleu) : le mur ne masque presque rien, les symboles doivent porter seuls.
  const thin = wall.width < 0.25;
  // Montants des arches : murs épais, dépassent du bord intérieur du mur de 0,1 case ; murs fins, montants
  // d'une épaisseur de mur au-delà du bord et plus longs que l'ouverture n'est large de mur (0,8 case).
  const postW = thin ? inner + wall.width : inner + 0.1;
  const postH = thin ? 0.5 + 2 * wall.width : 0.5;
  const postY = (1 - postH) / 2;
  const posts = `<rect x="0" y="${f(postY)}" width="${f(postW)}" height="${f(postH)}" fill="${ink}"/>`
    + `<rect x="${f(1 - postW)}" y="${f(postY)}" width="${f(postW)}" height="${f(postH)}" fill="${ink}"/>`;
  // Barreaux des herses : quatre, répartis sur la partie visible de l'ouverture.
  const bars = [0, 1, 2, 3].map((k) => inner + ((k + 0.5) * (1 - 2 * inner)) / 4);
  const jambs = `<rect x="0.02" y="0.14" width="0.17" height="0.72" fill="${ink}"/>`
    + `<rect x="0.82" y="0.14" width="0.17" height="0.72" fill="${ink}"/>`;
  const leaf = `<rect x="0.16" y="0.24" width="0.68" height="0.52" fill="${paper}" stroke="${ink}" stroke-width="0.08"/>`
    + `<path d="M0.2 0.5H0.8" stroke="${ink}" stroke-width="0.05"/>`;
  switch (kind) {
    case 'normal':
      return { under: '', rotated: jambs + leaf, upright: '' };
    case 'locked':
      // trou de serrure plein, cerné de papier pour se détacher du trait médian du battant
      return {
        under: '',
        rotated: jambs + leaf,
        upright: `<g class="keyhole" fill="${ink}" stroke="${paper}" stroke-width="0.04">`
          + `<path d="M0.45 0.47A0.11 0.11 0 1 1 0.55 0.47L0.6 0.71H0.4z"/></g>`,
      };
    case 'secret': {
      // le mur continue à travers l'ouverture ; « S » à cheval, cerné de papier
      const band = `<rect x="0" y="${f(0.5 - wall.width / 2)}" width="1" height="${f(wall.width)}" fill="${ink}"/>`;
      const halo = (w: number) => `<path d="${S_PATH}" stroke="${paper}" stroke-width="${w}"/>`;
      const stroke = `<path d="${S_PATH}" stroke="${ink}" stroke-width="0.1"/>`;
      // murs fins : halo réduit, posé sous le mur, qu'il n'entame donc jamais ; le trait du S passe par-dessus
      if (thin) {
        return {
          under: `<g class="secret-s-halo" fill="none" stroke-linecap="round">${halo(0.18)}</g>`,
          rotated: band,
          upright: `<g class="secret-s" fill="none" stroke-linecap="round">${stroke}</g>`,
        };
      }
      return {
        under: '',
        rotated: band,
        upright: `<g class="secret-s" fill="none" stroke-linecap="round">${halo(0.22)}${stroke}</g>`,
      };
    }
    case 'portcullis':
      return {
        // barreaux serrés en travers de l'ouverture, sur une traverse d'un mur à l'autre
        under: '',
        rotated: `<g class="bars" fill="${ink}"><path d="M0 0.5H1" stroke="${ink}" stroke-width="0.06"/>`
          + bars.map((x) => `<rect x="${f(x - 0.035)}" y="0.29" width="0.07" height="0.42"/>`).join('') + `</g>`,
        upright: '',
      };
    case 'arch':
      return { under: '', rotated: posts, upright: '' };
    case 'none':
    case 'barricade':
      // barricade : planches dessinées sous les murs par `barricadesSvg` ; ici, rien (zone de clic seulement)
      return { under: '', rotated: '', upright: '' };
  }
}

/**
 * Portes, selon leur type (§7.1) ; la porte extérieure ajoute une flèche pointant vers l'intérieur du donjon
 * (toujours normale dans un donjon taillé ; dans un mode de grotte, emplacement de passage dessiné selon son
 * type, ouvert par défaut : flèche seule). Emplacement de passage (3b §7.2) : `none` ⇒ rien ; porte sur la
 * première case, les autres cases étant barricadées par `barricadesSvg` (sous les murs). `wall` : murs du
 * style (mur continu des secrètes, montants des herses et arches).
 * `interactive` (aperçu seulement) : `data-door`, zone de clic et info-bulle sur chaque porte retouchable
 * (`isRetouchable`) ; un emplacement vide n'y a que sa zone de clic, « Ajouter une porte » (3b §7.4).
 */
export function doorsSvg(
  level: Level,
  palette: StylePalette,
  filter?: ReadonlySet<string>,
  wall: DoorWall = { width: 0.15, jitter: 0 },
  interactive = false,
  fixedDoors?: ReadonlySet<number>,
): string {
  let inside: Set<string> | null = null;
  let out = '';
  for (const d of level.doors) {
    if (!onPage(d, filter)) continue;
    // aperçu : zone de clic d'une porte retouchable, info-bulle selon son type (vide : « Ajouter une porte »)
    const span = d.passage?.width ?? 1;
    const size = d.orientation === 'h' ? `width="${span}" height="1"` : `width="1" height="${span}"`;
    const tip = d.kind === 'none' ? t('tooltip.addDoor') : t('tooltip.door', { kind: t(`doorKind.${d.outside && !d.passage ? 'normal' : d.kind}`) });
    const hit = interactive && !fixedDoors?.has(d.id) && isRetouchable(d)
      ? { attr: ` data-door="${d.id}"`, zone: `<rect ${size} fill="transparent"/><title>${tip}</title>` }
      : { attr: '', zone: '' };
    // emplacement de passage vide : rien n'est dessiné (3b §7.2), sauf la zone de clic de l'aperçu ; la porte
    // extérieure garde sa flèche
    if (d.kind === 'none' && !d.outside) {
      if (hit.attr) out += `<g class="door door-none"${hit.attr} transform="translate(${d.at.x} ${d.at.y})">${hit.zone}</g>`;
      continue;
    }
    const kind: DoorKind = d.outside && !d.passage ? 'normal' : d.kind;
    // barricade : planches sous les murs (`barricadesSvg`) ; le groupe ne sert qu'à la zone de clic de l'aperçu
    if (kind === 'barricade' && !d.outside && !interactive) continue;
    const { under, rotated, upright } = doorParts(kind, palette, wall);
    // porte dessinée dans le repère d'un mur horizontal, tournée de 90° pour un mur vertical
    const rot = d.orientation === 'h' ? '' : ' transform="rotate(90 0.5 0.5)"';
    // le « S » des secrètes tourne avec le mur, pour que le mur le coupe toujours en travers (jamais en « $ ») ;
    // serrure et flèche restent droites
    const turn = (part: string): string => (kind === 'secret' && rot && part ? `<g${rot}>${part}</g>` : part);
    let body = `${turn(under)}<g${rot}>${rotated}</g>${turn(upright)}`;
    if (d.outside) {
      if (!inside) {
        inside = new Set<string>();
        for (const r of level.rooms) for (const p of shapeCells(r.shape)) inside.add(pointKey(p));
        for (const c of level.corridors) for (const p of c.cells) inside.add(pointKey(p));
      }
      const { dx, dy } = inwardOf(d, inside);
      const cx = 0.5 - dx, cy = 0.5 - dy; // centre de la case extérieure
      const angle = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
      body += `<g class="entry-arrow" transform="translate(${f(cx)} ${f(cy)}) rotate(${angle})" fill="${palette.ink}" stroke="${palette.paper}" stroke-width="0.07" stroke-linejoin="round">`
        + `<path d="M-0.4 -0.08H0.05V-0.28L0.42 0L0.05 0.28V0.08H-0.4z"/></g>`;
    }
    const cls = d.outside ? 'door door-outside' : kind === 'normal' ? 'door' : `door door-${kind}`;
    out += `<g class="${cls}"${hit.attr} transform="translate(${d.at.x} ${d.at.y})">${hit.zone}${body}</g>`;
  }
  return out;
}
