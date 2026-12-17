/**
 * Lien de partage d'une pile de niveaux.
 *
 * Un seul niveau : exactement `paramsToQuery & renderToQuery & retouches`, comme avant les multi-niveaux.
 * Plusieurs niveaux : le rez-de-chaussée garde ses clés sans préfixe, puis
 *   nv=1,0,-1                      niveaux, du plus haut au plus bas
 *   e1.<clé>=… / s1.<clé>=…        réglages d'un autre niveau (clés de params, th, et, dec, env, pil, dk, fn) ;
 *                                  une valeur égale à la valeur par défaut est omise
 *   e1.ct=b:s:0,0:5x4,6x6          contour de bandes : b:<côté>:<x>,<y>:<h>x<hw>[x<court>],… (origine du plan orienté)
 *   e1.ct=z:-4,-3,30,28[:s]        contour de zone : z:<x>,<y>,<w>,<h>[:<côté>] ; côté : bord d'entrée figé d'un
 *                                  niveau symétrique tiré dans la zone (`FrozenContour` zone `side`), absent des
 *                                  liens d'avant (il suit alors le rez-de-chaussée)
 *   e1.kz=12,7,3,3/20,7,3,3;4,4,3,3:s  zones gardées d'escaliers retirés (`LevelSpec.kept`), un groupe par escalier,
 *                                  `:s` : l'escalier retiré était un colimaçon (`KeptZones.spiral`)
 *   st=A:0:-1:12,7,3,3/20,7,3,3;B:… escaliers : <lettre>:<haut>:<bas>:<zone>/<zone>[:<marques>] (zone = x,y,w,h) ;
 *                                  marques : `p` extrémité du niveau intérieur posée dans son plan existant
 *                                  (`Stairway.placed`), `s` colimaçon (`Stairway.spiral`), dans cet ordre (`ps`)
 * Les réglages communs (dessin, grille, roche, limites de zone) ne sont jamais préfixés. Seed absente d'un niveau :
 * `<seed du rez-de-chaussée>-<marque>`. Le contour s'écrit aussi sans préfixe (`ct`) pour le rez-de-chaussée.
 * Un lien abîmé est normalisé sans erreur (rez-de-chaussée ajouté, 5 niveaux au plus, pas de trou ; contours et zones
 * de taille nulle ignorés). Les escaliers hors des contours sont écartés ensuite par `generateStack`.
 */
import type { StateId, ThemeId } from '../decor/ids';
import type { Band } from '../gen/building/footprint';
import { DEFAULT_RENDER, renderFromQuery, renderToQuery, type RenderOptions } from '../render/options';
import type { Rect, Side } from './geometry';
import { DEFAULT_PARAMS, paramsFromQuery, paramsToQuery } from './params';
import { floorKey, MAX_LEVELS, type DungeonStack, type FrozenContour, type KeptZones, type LevelSpec, type Stairway } from './stack';

const AMBIANCE_KEYS = ['th', 'et', 'dec', 'env'] as const;
const RETOUCHE_KEYS = ['pil', 'dk', 'fn'] as const;
const SIDES: readonly Side[] = ['n', 's', 'e', 'w'];

const prefixOf = (floor: number): string => (floor === 0 ? '' : `${floorKey(floor)}.`);
const derivedSeed = (rootSeed: string, floor: number): string => `${rootSeed}-${floorKey(floor)}`;
const entries = (q: string): [string, string][] => [...new URLSearchParams(q).entries()];

function contourToString(c: FrozenContour): string {
  if (c.kind === 'zone') return `z:${c.rect.x},${c.rect.y},${c.rect.w},${c.rect.h}${c.side ? `:${c.side}` : ''}`;
  const bands = c.bands.map((b) => `${b.h}x${b.hw}${b.court === undefined ? '' : `x${b.court}`}`).join(',');
  return `b:${c.side}:${c.origin.x},${c.origin.y}:${bands}`;
}

const int = (s: string): number | null => (/^-?\d+$/.test(s) ? Number(s) : null);

function intList(s: string, n: number): number[] | null {
  const parts = s.split(',').map(int);
  return parts.length === n && parts.every((v) => v !== null) ? (parts as number[]) : null;
}

function contourFromString(s: string | null): FrozenContour | undefined {
  if (!s) return undefined;
  const [kind, ...rest] = s.split(':');
  if (kind === 'z' && (rest.length === 1 || rest.length === 2)) {
    const v = intList(rest[0]!, 4);
    const side = rest.length === 2 ? SIDES.find((x) => x === rest[1]) : undefined;
    if (!v || v[2]! <= 0 || v[3]! <= 0 || (rest.length === 2 && !side)) return undefined;
    const rect = { x: v[0]!, y: v[1]!, w: v[2]!, h: v[3]! };
    return side ? { kind: 'zone', rect, side } : { kind: 'zone', rect };
  }
  if (kind === 'b' && rest.length === 3) {
    const side = SIDES.find((x) => x === rest[0]);
    const o = intList(rest[1]!, 2);
    const bands: Band[] = [];
    for (const part of rest[2]!.split(',')) {
      const m = /^(\d+)x(\d+)(?:x(\d+))?$/.exec(part);
      if (!m || Number(m[1]) === 0 || Number(m[2]) === 0 || m[3] === '0') return undefined;
      bands.push(m[3] === undefined ? { h: Number(m[1]), hw: Number(m[2]) } : { h: Number(m[1]), hw: Number(m[2]), court: Number(m[3]) });
    }
    return side && o ? { kind: 'bands', bands, side, origin: { x: o[0]!, y: o[1]! } } : undefined;
  }
  return undefined;
}

const rectsToString = (rs: readonly Rect[]): string => rs.map((r) => `${r.x},${r.y},${r.w},${r.h}`).join('/');

/** Zones `x,y,w,h` séparées par `/` ; null si l'une est mal écrite ou de taille nulle. */
function rectsFromString(s: string): Rect[] | null {
  const rects: Rect[] = [];
  for (const part of s.split('/')) {
    const v = intList(part, 4);
    if (!v || v[2]! <= 0 || v[3]! <= 0) return null;
    rects.push({ x: v[0]!, y: v[1]!, w: v[2]!, h: v[3]! });
  }
  return rects;
}

const keptToString = (kept: readonly KeptZones[]): string => kept.map((g) => `${rectsToString(g.at)}${g.spiral ? ':s' : ''}`).join(';');

function keptFromString(s: string | null): KeptZones[] | undefined {
  const groups: KeptZones[] = [];
  for (const g of (s ?? '').split(';')) {
    const [zones, flag] = g.split(':');
    const at = zones ? rectsFromString(zones) : null;
    if (!at) continue;
    groups.push(flag === 's' ? { at, spiral: true } : { at });
  }
  return groups.length > 0 ? groups : undefined;
}

function stairwayToString(s: Stairway): string {
  const flags = `${s.placed ? 'p' : ''}${s.spiral ? 's' : ''}`;
  return `${s.id}:${s.upper}:${s.lower}:${rectsToString(s.at)}${flags ? `:${flags}` : ''}`;
}

function stairwayFromString(s: string): Stairway | null {
  const [id, up, low, at, flags = ''] = s.split(':');
  const upper = int(up ?? '');
  const lower = int(low ?? '');
  if (!id || !/^\w+$/.test(id) || upper === null || lower === null || lower !== upper - 1 || !at) return null;
  const rects = rectsFromString(at);
  if (!rects) return null;
  const out: Stairway = { id, upper, lower, at: rects };
  if (flags.includes('p')) out.placed = true;
  if (flags.includes('s')) out.spiral = true;
  return out;
}

/** Marques de niveaux d'un lien : rez-de-chaussée ajouté, sans trou, 5 au plus, du haut vers le bas. */
function normalizeFloors(raw: string | null): number[] {
  const asked = new Set<number>([0]);
  for (const s of (raw ?? '').split(',')) {
    const n = int(s.trim());
    if (n !== null) asked.add(n);
  }
  let top = 0;
  while (asked.has(top + 1)) top++;
  let bottom = 0;
  while (asked.has(bottom - 1)) bottom--;
  while (top - bottom + 1 > MAX_LEVELS) {
    if (top >= -bottom) top--;
    else bottom++;
  }
  const floors: number[] = [];
  for (let f = top; f >= bottom; f--) floors.push(f);
  return floors;
}

export function stackToQuery(stack: DungeonStack, common: RenderOptions): string {
  const ground = stack.levels.find((l) => l.floor === 0) ?? stack.levels[0]!;
  const parts: string[] = [paramsToQuery(ground.params), renderToQuery({ ...common, ...ground.ambiance })];
  if (ground.retouchesQuery) parts.push(ground.retouchesQuery);
  if (ground.contour) parts.push(`ct=${contourToString(ground.contour)}`);
  if (ground.kept) parts.push(`kz=${keptToString(ground.kept)}`);
  if (stack.levels.length > 1) {
    parts.push(`nv=${stack.levels.map((l) => l.floor).join(',')}`);
    for (const level of stack.levels) {
      if (level === ground) continue;
      const pre = prefixOf(level.floor);
      const own = new Map(entries(paramsToQuery({ ...level.params })));
      const base = new Map(entries(paramsToQuery({ ...DEFAULT_PARAMS, seed: derivedSeed(ground.params.seed, level.floor) })));
      const sp = new URLSearchParams();
      for (const [k, v] of own) if (k !== 'v' && v !== (base.get(k))) sp.set(pre + k, v);
      const rend = new Map(entries(renderToQuery({ ...DEFAULT_RENDER, ...level.ambiance })));
      for (const k of AMBIANCE_KEYS) if (rend.has(k)) sp.set(pre + k, rend.get(k)!);
      const q = sp.toString();
      if (q) parts.push(q);
      // retouches et contour : valeurs en clair (`,` et `:` non encodés)
      for (const frag of level.retouchesQuery.split('&')) if (frag) parts.push(pre + frag);
      if (level.contour) parts.push(`${pre}ct=${contourToString(level.contour)}`);
      if (level.kept) parts.push(`${pre}kz=${keptToString(level.kept)}`);
    }
    if (stack.stairways.length > 0) parts.push(`st=${stack.stairways.map(stairwayToString).join(';')}`);
  }
  return parts.join('&');
}

export function stackFromQuery(q: string): { stack: DungeonStack; common: RenderOptions; version: number | null } {
  const sp = new URLSearchParams(q);
  const { params: ground, version } = paramsFromQuery(q);
  const common = renderFromQuery(q);
  const floors = normalizeFloors(sp.get('nv'));
  const levels: LevelSpec[] = floors.map((floor) => {
    const pre = prefixOf(floor);
    const own = new URLSearchParams();
    const retouches: string[] = [];
    for (const [k, v] of sp) {
      if (!k.startsWith(pre) || (pre === '' && k.includes('.'))) continue;
      const bare = k.slice(pre.length);
      if (bare.includes('.')) continue;
      if ((RETOUCHE_KEYS as readonly string[]).includes(bare)) continue;
      own.set(bare, v);
    }
    for (const k of RETOUCHE_KEYS) {
      const v = sp.get(pre + k);
      if (v !== null && v !== '') retouches.push(`${k}=${v}`);
    }
    const contour = contourFromString(sp.get(`${pre}ct`));
    const kept = keptFromString(sp.get(`${pre}kz`));
    if (floor === 0) {
      return {
        floor,
        params: ground,
        ambiance: { theme: common.theme, state: common.state, decor: common.decor, environment: common.environment },
        retouchesQuery: retouches.join('&'),
        ...(contour ? { contour } : {}),
        ...(kept ? { kept } : {}),
      };
    }
    // Une seed absente ou vide (`e1.seed=`) est dérivée : une seed vide ne peut pas être générée.
    if (!own.get('seed')) own.set('seed', derivedSeed(ground.seed, floor));
    const r = renderFromQuery(own.toString());
    return {
      floor,
      params: paramsFromQuery(own.toString()).params,
      ambiance: { theme: r.theme, state: r.state, decor: r.decor, environment: r.environment },
      retouchesQuery: retouches.join('&'),
      ...(contour ? { contour } : {}),
      ...(kept ? { kept } : {}),
    };
  });
  const stairways: Stairway[] = [];
  const seen = new Set<number>();
  for (const s of (sp.get('st') ?? '').split(';')) {
    const w = s ? stairwayFromString(s) : null;
    if (!w || seen.has(w.upper) || !floors.includes(w.upper) || !floors.includes(w.lower)) continue;
    seen.add(w.upper);
    stairways.push(w);
  }
  return { stack: { levels, stairways }, common, version };
}
