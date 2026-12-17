import { pointKey, rectCells, type Point } from '../../core/geometry';
import type { Level } from '../../core/model';
import { Rng } from '../../core/rng';
import { shapeCells } from '../../core/shapes';
import { SYMBOLS } from '../decor/symbols';
import { f } from '../fmt';
import type { RenderGeometry } from '../geometry';
import type { Environment, RenderOptions } from '../options';
import type { RenderStyle, StylePalette } from '../styles';

/**
 * Sol extérieur d'un bâtiment (spec style symétrique §6 bis). Cadre élargi autour du sol : l'anneau de
 * maçonnerie (1 case), le parvis (3 cases) et quelques cases d'herbe avec ses arbres.
 */
export const EXTERIOR_MARGIN = 7;
/** Parvis dallé : cases au-delà de l'anneau de maçonnerie. */
const PAVING_WIDTH = 3;
/**
 * Un arbre pour environ 40 cases d'herbe, jamais à moins de 2 cases d'un mur, jamais collés (2 cases libres au
 * moins entre deux arbres) ; environ un sur quatre est un grand arbre de 2×2 cases (spec §6 ter).
 */
const CELLS_PER_TREE = 40;
const TREE_MIN_DIST = 3;
const TREE_GAP = 2;
const BIG_TREE_PROBABILITY = 0.25;
/** Herbe : part des cases qui reçoivent une touffe. Terre battue : points et cailloux. */
const TUFT_PROBABILITY = 0.35;
const DOT_PROBABILITY = 0.55;
const PEBBLE_PROBABILITY = 0.12;
/** Épaisseurs des traits du sol (en cases). */
const TUFT_STROKE = 0.04;
const JOINT_STROKE = 0.03;
const DOT_STROKE = 0.07;
const DIST_CAP = 9;
const N8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Plan symétrique (une galerie ou la cour d'un U dans le niveau) avec un environnement extérieur demandé. */
export function hasExterior(level: Level, options: RenderOptions): boolean {
  return options.environment !== 'underground' && level.rooms.some((r) => r.gallery || r.court);
}

/** Marge du cadre (`buildGeometry`) : élargie pour le sol extérieur, sinon celle par défaut (`undefined`). */
export function frameMargin(level: Level, options: RenderOptions): number | undefined {
  return hasExterior(level, options) ? EXTERIOR_MARGIN : undefined;
}

export interface ExteriorLayout {
  /** Cases de sol extérieur, triées (y puis x). */
  cells: Point[];
  /** Parvis dallé (Dallage seulement). */
  paving: Point[];
  /** Arbres (Herbe et Dallage) : case nord-ouest et côté (1 ou 2 cases). */
  trees: Tree[];
}

export interface Tree { x: number; y: number; size: 1 | 2 }

/**
 * Cases extérieures : hors sol, à plus d'une case du bâti (sol, carré des salles à forme et massifs ; l'anneau d'une case reste en
 * maçonnerie), reliées au bord du cadre (renfoncements de façade compris ; vides sans explication exclus car
 * fermés, cour du U aussi : c'est une salle, voir `courtGroundSvg`) ; plus la case devant chaque porte extérieure. Dallage : le parvis est fait des cases à 3 cases
 * au plus de l'anneau. Arbres (sauf Terre battue) : sur l'herbe, à 2 cases au moins de tout mur, environ un pour
 * 40 cases d'herbe, un sur quatre environ en 2×2, tirés sur `rng` (`trees` : places, `tree-size` : tailles).
 */
export function exteriorLayout(level: Level, geom: RenderGeometry, environment: Exclude<Environment, 'underground'>, rng: Rng): ExteriorLayout {
  const fr = geom.frame;
  const { w, h } = fr;
  const idx = (x: number, y: number) => (y - fr.y) * w + (x - fr.x);
  const inFrame = (x: number, y: number) => x >= fr.x && y >= fr.y && x < fr.x + w && y < fr.y + h;
  // distance de Tchebychev au bâti, par parcours en largeur (8 voisines)
  const dist = new Uint8Array(w * h).fill(DIST_CAP);
  const queue: number[] = [];
  const seed = (p: Point) => {
    if (!inFrame(p.x, p.y) || dist[idx(p.x, p.y)] === 0) return;
    dist[idx(p.x, p.y)] = 0;
    queue.push(idx(p.x, p.y));
  };
  for (const p of geom.floorCells) seed(p);
  // carré entier des rotondes et octogones : leurs coins sont de la maçonnerie du bâtiment
  for (const r of level.rooms) for (const p of rectCells(r.shape.rect)) seed(p);
  for (const ft of level.features ?? []) if (ft.kind === 'solid') for (const p of rectCells(ft.rect)) seed(p);
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head]!;
    const x = fr.x + (c % w), y = fr.y + Math.floor(c / w);
    const d = dist[c]! + 1;
    if (d >= DIST_CAP) continue;
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy;
      if (!inFrame(nx, ny) || dist[idx(nx, ny)]! <= d) continue;
      dist[idx(nx, ny)] = d;
      queue.push(idx(nx, ny));
    }
  }
  const dAt = (x: number, y: number) => dist[idx(x, y)]!;
  // extérieur : relié au bord du cadre (4 voisines), à 2 cases au moins du bâti
  const ext = new Uint8Array(w * h);
  const stack: Point[] = [];
  const push = (x: number, y: number) => {
    if (!inFrame(x, y) || ext[idx(x, y)] || dAt(x, y) < 2) return;
    ext[idx(x, y)] = 1;
    stack.push({ x, y });
  };
  for (let x = fr.x; x < fr.x + w; x++) { push(x, fr.y); push(x, fr.y + h - 1); }
  for (let y = fr.y; y < fr.y + h; y++) { push(fr.x, y); push(fr.x + w - 1, y); }
  while (stack.length > 0) {
    const c = stack.pop()!;
    for (const [dx, dy] of N4) push(c.x + dx, c.y + dy);
  }
  // devant une porte extérieure : la case hors du bâtiment, contre le sol extérieur
  for (const door of level.doors) {
    if (!door.outside) continue;
    const across = door.orientation === 'h' ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
    for (const [dx, dy] of across) {
      const x = door.at.x + dx!, y = door.at.y + dy!;
      if (!inFrame(x, y) || geom.isFloor(x, y)) continue;
      if (N4.some(([ex, ey]) => inFrame(x + ex, y + ey) && ext[idx(x + ex, y + ey)] === 1)) ext[idx(x, y)] = 2;
    }
  }
  const cells: Point[] = [];
  for (let y = fr.y; y < fr.y + h; y++) for (let x = fr.x; x < fr.x + w; x++) if (ext[idx(x, y)]) cells.push({ x, y });
  const isExt = (x: number, y: number) => inFrame(x, y) && ext[idx(x, y)] !== 0;
  const paving = environment === 'paving' ? cells.filter((c) => dAt(c.x, c.y) <= 1 + PAVING_WIDTH) : [];
  const paved = new Set(paving.map(pointKey));

  const trees: Tree[] = [];
  if (environment !== 'dirt') {
    const grass = cells.filter((c) => !paved.has(pointKey(c)));
    const want = Math.round(grass.length / CELLS_PER_TREE);
    // case d'arbre : sur l'herbe, à 2 cases au moins du bâti, ses 8 voisines sur l'herbe
    const spot = (x: number, y: number) => isExt(x, y) && !paved.has(`${x},${y}`) && dAt(x, y) >= TREE_MIN_DIST
      && N8.every(([dx, dy]) => isExt(x + dx, y + dy) && !paved.has(`${x + dx},${y + dy}`));
    const spots = grass.filter((c) => spot(c.x, c.y));
    const fits = (t: Tree) => [[0, 0], [1, 0], [0, 1], [1, 1]].slice(0, t.size === 2 ? 4 : 1).every(([dx, dy]) => spot(t.x + dx!, t.y + dy!));
    const clear = (t: Tree) => trees.every((o) => Math.max(o.x - (t.x + t.size), t.x - (o.x + o.size), o.y - (t.y + t.size), t.y - (o.y + o.size)) >= TREE_GAP);
    const size = rng.fork('tree-size');
    for (const c of rng.fork('trees').shuffle(spots)) {
      if (trees.length >= want) break;
      // grand arbre tiré : 2×2 s'il tient, sinon un arbre d'une case
      const options: Tree[] = size.chance(BIG_TREE_PROBABILITY) ? [{ ...c, size: 2 }, { ...c, size: 1 }] : [{ ...c, size: 1 }];
      const t = options.find((o) => fits(o) && clear(o));
      if (t) trees.push(t);
    }
    trees.sort((a, b) => a.y - b.y || a.x - b.x);
  }
  return { cells, paving, trees };
}

/**
 * Cases (`"x,y"`) du décor extérieur dessiné : parvis dallé et cases des arbres, d'après la même mise en place que
 * `exteriorSvg` (mêmes tirages sur `fork('render').fork('exterior')`). Vide hors des plans symétriques et en souterrain.
 */
export function exteriorDecorCells(level: Level, geom: RenderGeometry, options: RenderOptions, seed: string): Set<string> {
  const cells = new Set<string>();
  if (!hasExterior(level, options) || geom.floorCells.length === 0) return cells;
  const rng = new Rng(seed).fork('render').fork('exterior');
  const lay = exteriorLayout(level, geom, options.environment as Exclude<Environment, 'underground'>, rng);
  for (const c of lay.paving) cells.add(pointKey(c));
  for (const t of lay.trees) for (const c of rectCells({ x: t.x, y: t.y, w: t.size, h: t.size })) cells.add(pointKey(c));
  return cells;
}

/**
 * Sol extérieur dessiné (spec §6 bis), après la roche et avant le sol du bâtiment : `<g class="exterior <env>">`
 * avec le fond au papier des cases extérieures (sauf Plan bleu, qui garde son fond), la texture (touffes d'herbe,
 * dalles à joints décalés, points et cailloux) et les arbres (`<g class="tree">`), au trait de la grille du style
 * (Plan bleu : trait clair). Rien hors des plans symétriques, en souterrain, ni sur une page de salle masquée.
 * Tirages sur `rng` (`fork('render').fork('exterior')`).
 */
export function exteriorSvg(
  level: Level, geom: RenderGeometry, options: RenderOptions, palette: StylePalette, style: RenderStyle, rng: Rng,
  floorFilter?: ReadonlySet<string>,
): string {
  if (floorFilter || !hasExterior(level, options) || geom.floorCells.length === 0) return '';
  const environment = options.environment as Exclude<Environment, 'underground'>;
  const lay = exteriorLayout(level, geom, environment, rng);
  const blue = style.id === 'blueprint';
  const ink = palette.grid;
  // fond : rangées de cases fusionnées
  let cover = '';
  const row = new Map<number, number[]>();
  for (const c of lay.cells) (row.get(c.y) ?? row.set(c.y, []).get(c.y)!).push(c.x);
  for (const [y, xs] of row) {
    for (let i = 0; i < xs.length;) {
      let j = i;
      while (j + 1 < xs.length && xs[j + 1] === xs[j]! + 1) j++;
      cover += `M${xs[i]} ${y}h${xs[j]! - xs[i]! + 1}v1h${-(xs[j]! - xs[i]! + 1)}z`;
      i = j + 1;
    }
  }
  const paved = new Set(lay.paving.map(pointKey));
  const treeAt = new Set(lay.trees.flatMap((t) => rectCells({ x: t.x, y: t.y, w: t.size, h: t.size }).map(pointKey)));
  const texture = groundTexture(lay.cells, paved, environment === 'dirt' ? 'dirt' : 'grass', treeAt, rng.fork('ground'), ink);
  const inked = style.wall.jitter > 0;
  const trees = lay.trees.map((t) => {
    const svg = SYMBOLS.tree!({ prop: 'tree', x: t.x, y: t.y, w: t.size, h: t.size, rot: 0, roomId: 0 }, ink, blue ? palette.rock : palette.paper, style.decorStroke, inked ? rng.fork(`tree-${t.x},${t.y}`) : null);
    return `<g class="tree${t.size === 2 ? ' big' : ''}">${svg}</g>`;
  }).join('');
  const back = blue || !cover ? '' : `<path class="ground" d="${cover}" fill="${palette.paper}"/>`;
  return `<g class="exterior ${environment}">${back}${texture}${trees}</g>`;
}

/**
 * Texture d'un sol extérieur, cases dans l'ordre : dalles à joints décalés (cases de `paved`, bord fermé),
 * sinon touffes d'herbe (hors cases `skip`, celles des arbres) ou points et cailloux de terre battue, tirés sur
 * `ground.fork('<x,y>')` ; au trait `ink`.
 */
function groundTexture(
  cells: readonly Point[], paved: ReadonlySet<string>, rest: 'grass' | 'dirt', skip: ReadonlySet<string>, ground: Rng, ink: string,
): string {
  let grass = '', joints = '', dots = '', pebbles = '';
  for (const c of cells) {
    const k = pointKey(c);
    const g = ground.fork(k);
    if (paved.has(k)) {
      // dalles d'une case, joints décalés d'une demi-case une rangée sur deux ; bord du parvis fermé
      const off = Math.abs(c.y) % 2 ? 0.5 : 0;
      joints += `M${c.x} ${c.y}h1M${f(c.x + off)} ${c.y}v1`;
      if (!paved.has(`${c.x},${c.y + 1}`)) joints += `M${c.x} ${c.y + 1}h1`;
      if (off && !paved.has(`${c.x - 1},${c.y}`)) joints += `M${c.x} ${c.y}v1`;
      if (!paved.has(`${c.x + 1},${c.y}`)) joints += `M${c.x + 1} ${c.y}v1`;
    } else if (rest === 'dirt') {
      for (let i = 0; i < 2; i++) {
        if (g.next() < DOT_PROBABILITY) dots += `M${f(c.x + 0.1 + g.next() * 0.8)} ${f(c.y + 0.1 + g.next() * 0.8)}h0.01`;
      }
      if (g.next() < PEBBLE_PROBABILITY) {
        const cx = c.x + 0.25 + g.next() * 0.5, cy = c.y + 0.25 + g.next() * 0.5;
        const r = 0.08 + g.next() * 0.06;
        const pts = Array.from({ length: 5 }, (_, i) => {
          const a = (i / 5) * 2 * Math.PI + g.next() * 0.5, rr = r * (0.75 + g.next() * 0.5);
          return `${f(cx + rr * Math.cos(a))} ${f(cy + rr * Math.sin(a) * 0.8)}`;
        });
        pebbles += `M${pts.join('L')}Z`;
      }
    } else if (!skip.has(k) && g.next() < TUFT_PROBABILITY) {
      // touffe : trois brins en éventail
      const cx = c.x + 0.2 + g.next() * 0.6, cy = c.y + 0.35 + g.next() * 0.5;
      grass += `M${f(cx - 0.12)} ${f(cy - 0.12)}L${f(cx)} ${f(cy)}L${f(cx + 0.03)} ${f(cy - 0.2)}M${f(cx)} ${f(cy)}L${f(cx + 0.14)} ${f(cy - 0.1)}`;
    }
  }
  const stroke = (d: string, width: number, cap = 'round') =>
    d ? `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${f(width)}" stroke-linecap="${cap}"/>` : '';
  return `${stroke(grass, TUFT_STROKE)}${stroke(joints, JOINT_STROKE, 'butt')}${stroke(dots, DOT_STROKE)}`
    + `${pebbles ? `<path d="${pebbles}" fill="none" stroke="${ink}" stroke-width="${f(JOINT_STROKE)}" stroke-linejoin="round"/>` : ''}`;
}

/**
 * Sol de la cour d'un U hors du souterrain (spec §6 ter), dessiné juste après le sol du bâtiment :
 * `<g class="court-ground <env>">`, dalles en Dallage, herbe sans arbres en Herbe, terre en Terre battue, au trait
 * de la grille du style. Sur une page de salle, seules les cases filtrées (mêmes tirages que le plan entier).
 * Tirages sur `rng.fork('court')` (`rng` : `fork('render').fork('exterior')`). Rien en souterrain ni sans cour.
 */
export function courtGroundSvg(
  level: Level, options: RenderOptions, palette: StylePalette, rng: Rng, floorFilter?: ReadonlySet<string>,
): string {
  if (options.environment === 'underground') return '';
  const cells = level.rooms.filter((r) => r.court).flatMap((r) => shapeCells(r.shape))
    .filter((c) => !floorFilter || floorFilter.has(pointKey(c)))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  if (cells.length === 0) return '';
  const env = options.environment;
  const paved = new Set(env === 'paving' ? cells.map(pointKey) : []);
  const texture = groundTexture(cells, paved, env === 'dirt' ? 'dirt' : 'grass', new Set(), rng.fork('court'), palette.grid);
  return texture ? `<g class="court-ground ${env}">${texture}</g>` : '';
}
