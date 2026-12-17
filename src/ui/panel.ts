import { CAVE_MODES, type DoorMix, type EntrancePosition, type Footprint, type GenerationParams } from '../core/model';
import { maxCorridors, normalizeParams } from '../core/params';
import type { DungeonStack } from '../core/stack';
import { STATE_IDS, THEME_IDS, type StateId, type ThemeId } from '../decor/ids';
import { t, type MessageKey } from '../i18n';
import {
  ENVIRONMENTS, STYLE_IDS, ZONE_BOUNDS, normalizeRender, type Environment, type GridKind, type GridLine, type RenderOptions, type StyleId, type ZoneBounds,
} from '../render/options';
import { resolveSeed } from './app';
import { DOOR_MIX_KEYS, doorMixCaps } from './doorMix';
import { applyPlacePreset, levelParams, SINGLE_LEVEL, type PanelLevel } from './placePresets';
import { createScheduler } from './schedule';
import { randomSeed } from './seed';

const ENTRANCES: readonly EntrancePosition[] = ['edge-n', 'edge-s', 'edge-e', 'edge-w', 'edge-any', 'center'];
type ConnectionPreference = GenerationParams['connectionPreference'];
const GRIDS: readonly GridKind[] = ['none', 'square', 'hex'];
const GRID_LINES: readonly GridLine[] = ['dots', 'dashes'];
const PREFERENCES: readonly ConnectionPreference[] = ['corridor', 'direct'];
type RoomShapes = GenerationParams['roomShapes'];
export const PANEL_ROOM_SHAPES: readonly RoomShapes[] = ['rect', 'varied', 'caves', 'cavern', 'mixed'];
/** Menus « Thème » et « État » de la section Rendu (5a §9). */
export const PANEL_THEMES: readonly (ThemeId | 'none')[] = ['none', ...THEME_IDS];
export const PANEL_STATES: readonly StateId[] = STATE_IDS;
const BIG_SIZES: readonly GenerationParams['bigRoomSize'][] = ['large', 'xlarge'];

export const PANEL_FOOTPRINTS: readonly Footprint[] = ['auto', 'rect', 't', 'cross', 'u'];

/**
 * Réglages grisés selon les formes (3b §5.5) et le plan symétrique (style symétrique §4). « Connexion préférée » et
 * « Nombre de couloirs » : modes de grotte et plan symétrique ; « Salles rondes » : Grottes, Caverne et plan
 * symétrique (le Mixte garde ses salles taillées rondes) ; grandes salles et portes de passage : plan symétrique
 * seulement ; la case « Plan symétrique » : les trois modes de grotte.
 */
export function lockedInShapes(shapes: RoomShapes, symmetric = false): {
  connection: boolean; round: boolean; symmetric: boolean; big: boolean; passage: boolean;
} {
  const sym = symmetric && !CAVE_MODES.has(shapes);
  return {
    connection: CAVE_MODES.has(shapes) || sym,
    round: shapes === 'caves' || shapes === 'cavern' || sym,
    symmetric: CAVE_MODES.has(shapes),
    big: sym,
    passage: sym,
  };
}

export type PanelFieldId = 'symmetric' | 'footprint' | 'environment' | 'zoneBounds' | 'connection' | 'corridors' | 'round' | 'big' | 'passage';

/** Réglages visibles (`true`) : un réglage sans effet dans le mode courant est masqué (refonte UI §8). */
export function panelVisibility(p: GenerationParams): Record<PanelFieldId, boolean> {
  const locked = lockedInShapes(p.roomShapes, p.symmetric);
  const cave = CAVE_MODES.has(p.roomShapes);
  const showSym = p.symmetric && !cave;
  return {
    symmetric: !locked.symmetric,
    footprint: showSym,
    environment: showSym,
    zoneBounds: cave,
    connection: !locked.connection,
    corridors: !locked.connection,
    round: !locked.round,
    big: !locked.big,
    passage: !locked.passage,
  };
}

export type { PanelLevel };

/**
 * Règles du niveau `floor` de la pile pour le panneau (spec multi-niveaux §5.3, §6.3) : contour figé dès que le niveau
 * a un voisin ou qu'il en a gardé un (`LevelSpec.contour`). Symétrique n'est jamais verrouillée (choix B).
 */
export function panelLevel(stack: DungeonStack, floor: number): PanelLevel {
  const spec = stack.levels.find((l) => l.floor === floor);
  const frozenSide = floor === 0 ? spec?.contour?.side : undefined;
  return {
    floor,
    contourFrozen: stack.levels.length > 1 || spec?.contour !== undefined,
    multiLevel: stack.levels.length > 1,
    ...(frozenSide ? { frozenSide } : {}),
  };
}

/** Entrée affichée : sur un rez-de-chaussée au contour figé portant un côté, c'est le côté réel du bâtiment, non modifiable. */
export function entranceDisplay(level: PanelLevel, entrance: EntrancePosition): { value: EntrancePosition; locked: boolean } {
  return level.floor === 0 && level.contourFrozen && level.frozenSide
    ? { value: `edge-${level.frozenSide}`, locked: true }
    : { value: entrance, locked: false };
}

/** Réglages masqués selon le niveau : Entrée hors rez-de-chaussée, Environnement sur un sous-sol, Emprise une fois le contour figé. */
export function levelVisibility(level: PanelLevel): { entrance: boolean; environment: boolean; footprint: boolean } {
  return { entrance: level.floor === 0, environment: level.floor >= 0, footprint: !level.contourFrozen };
}

/** Formes proposées : un étage n'est jamais en grottes (Grottes, Caverne, Mixte masqués). */
export function panelRoomShapes(level: PanelLevel): RoomShapes[] {
  return PANEL_ROOM_SHAPES.filter((k) => level.floor <= 0 || !CAVE_MODES.has(k));
}

/**
 * État de la case « Plan symétrique » après normalisation : en mode de grotte la génération l'ignore (paramètre
 * ramené à faux) mais la case garde le choix de l'utilisateur (grisée), pour le retrouver au retour en Rect.
 */
export function symmetricChecked(shapes: RoomShapes, normalized: boolean, current: boolean): boolean {
  return lockedInShapes(shapes).symmetric ? current : normalized;
}

/** Valeurs brutes des contrôles de la section Rendu (menus en texte, case à cocher en booléen). */
export interface RenderControls {
  style: string;
  rockTone: boolean;
  grid: string;
  gridLine: string;
  zoneBounds: string;
  theme: string;
  state: string;
  decor: boolean;
  environment: string;
}

/** Options de rendu lues des contrôles ; une valeur inconnue revient à sa valeur par défaut. */
export function renderFromControls(c: RenderControls): RenderOptions {
  return normalizeRender({
    style: c.style as StyleId,
    rockTone: c.rockTone,
    grid: c.grid as GridKind,
    gridLine: c.gridLine as GridLine,
    zoneBounds: c.zoneBounds as ZoneBounds,
    theme: c.theme as ThemeId,
    state: c.state as StateId,
    decor: c.decor,
    environment: c.environment as Environment,
  });
}

/** Valeurs à montrer dans les contrôles pour des options de rendu. */
export function renderToControls(r: RenderOptions): RenderControls {
  return { style: r.style, rockTone: r.rockTone, grid: r.grid, gridLine: r.gridLine, zoneBounds: r.zoneBounds, theme: r.theme, state: r.state, decor: r.decor, environment: r.environment };
}

/** Volets repliables du panneau (refonte UI §7). */
export const PANEL_SECTIONS = ['plan', 'doors', 'export'] as const;
export type PanelSection = (typeof PANEL_SECTIONS)[number];
/** Clé `localStorage` de l'état ouvert des volets. */
export const PANELS_KEY = 'dg.panels';

/** État ouvert des volets lu d'une valeur `localStorage` ; absente ou illisible ⇒ tous fermés. */
export function panelsOpen(raw: string | null): Record<PanelSection, boolean> {
  let v: unknown = null;
  try {
    v = raw === null ? null : JSON.parse(raw);
  } catch {
    v = null;
  }
  const o = v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return { plan: o.plan === true, doors: o.doors === true, export: o.export === true };
}

function loadPanels(): Record<PanelSection, boolean> {
  try {
    return panelsOpen(localStorage.getItem(PANELS_KEY));
  } catch {
    return panelsOpen(null);
  }
}

function savePanel(id: PanelSection, open: boolean): void {
  try {
    localStorage.setItem(PANELS_KEY, JSON.stringify({ ...loadPanels(), [id]: open }));
  } catch {
    // localStorage indisponible : l'état n'est simplement pas mémorisé.
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

function field(label: string, ...controls: HTMLElement[]): HTMLElement {
  const wrap = el('label', { className: 'field' });
  wrap.append(el('span', { className: 'field-label', textContent: label }), ...controls);
  return wrap;
}

function select(keys: readonly string[], prefix = ''): HTMLSelectElement {
  const s = el('select');
  for (const k of keys) s.append(el('option', { value: k, textContent: t(`option.${prefix}${k}` as MessageKey) }));
  return s;
}

export function mountPanel(
  root: HTMLElement,
  initial: { params: GenerationParams; render: RenderOptions; level?: PanelLevel },
  onChange: (p: GenerationParams, r: RenderOptions) => void,
  hooks: { onReroll(): void; onBack(): void; onNewDungeon(): void },
): {
  /** Réglages, rendu et règles du niveau affiché (le niveau sélectionné). */
  set(p: GenerationParams, r: RenderOptions, level?: PanelLevel): void;
  showRoundCount(n: number | null): void;
  setBackEnabled(on: boolean): void;
  exportRoot: HTMLElement;
} {
  const seed = el('input', { type: 'text', autocomplete: 'off', spellcheck: false });
  const seedValue = el('b');
  const editSeed = el('button', { type: 'button', className: 'link', textContent: t('button.editSeed') });
  const reroll = el('button', { type: 'button', className: 'reroll', textContent: t('button.reroll') });
  const back = el('button', { type: 'button', className: 'back', textContent: t('button.back'), title: t('button.backTitle') });
  const newDungeon = el('button', { type: 'button', className: 'link new-dungeon', textContent: t('button.newDungeon'), title: t('button.newDungeonTitle') });
  // règles du niveau affiché (spec multi-niveaux §10)
  let level: PanelLevel = initial.level ?? SINGLE_LEVEL;
  const rooms = el('input', { type: 'number', min: '2', max: '60', step: '1' });
  const roomsRange = el('input', { type: 'range', min: '2', max: '60', step: '1' });
  const pref = select(PREFERENCES);
  const auto = el('input', { type: 'checkbox' });
  const corr = el('input', { type: 'number', min: '0', step: '1' });
  const entrance = select(ENTRANCES);
  // valeur du lien, gardée telle quelle tant que le menu est grisé et affiche le côté réel du bâtiment
  let storedEntrance: EntrancePosition = 'edge-any';
  const loops = el('input', { type: 'range', min: '0', max: '0.5', step: '0.05' });
  const loopsValue = el('output');
  const shapes = select(PANEL_ROOM_SHAPES, 'roomShapes.');
  const symmetric = el('input', { type: 'checkbox' });
  const footprint = select(PANEL_FOOTPRINTS, 'footprint.');
  const bigCount = el('input', { type: 'number', min: '0', max: '3', step: '1' });
  const bigSize = select(BIG_SIZES, 'bigRoomSize.');
  const passage = el('input', { type: 'range', min: '0', max: '100', step: '1' });
  const passageValue = el('output');
  const roundAuto = el('input', { type: 'checkbox' });
  const round = el('input', { type: 'number', min: '0', step: '1' });
  // Types de portes : un curseur 0–100 % par type ; le maximum de chacun garde la somme ≤ 100 (doorMixCaps).
  const mix = Object.fromEntries(DOOR_MIX_KEYS.map((k) => [k, {
    range: el('input', { type: 'range', min: '0', max: '100', step: '1' }),
    value: el('output'),
  }])) as Record<keyof DoorMix, { range: HTMLInputElement; value: HTMLOutputElement }>;

  const style = select(STYLE_IDS, 'style.');
  const rock = el('input', { type: 'checkbox' });
  const grid = select(GRIDS, 'grid.');
  const gridLine = select(GRID_LINES, 'gridLine.');
  const zoneBounds = select(ZONE_BOUNDS, 'zoneBounds.');
  const theme = select(PANEL_THEMES, 'theme.');
  const state = select(PANEL_STATES, 'state.');
  const decor = el('input', { type: 'checkbox' });
  // Environnement : plans symétriques seulement (grisé sinon ; spec style symétrique §6 bis)
  const environment = select(ENVIRONMENTS, 'environment.');

  const readRender = (): RenderOptions => renderFromControls({
    style: style.value,
    rockTone: rock.checked,
    grid: grid.value,
    gridLine: gridLine.value,
    zoneBounds: zoneBounds.value,
    theme: theme.value,
    state: state.value,
    decor: decor.checked,
    environment: environment.value,
  });
  const syncRender = (r: RenderOptions): void => {
    const c = renderToControls(r);
    style.value = c.style;
    rock.checked = c.rockTone;
    grid.value = c.grid;
    gridLine.value = c.gridLine;
    gridLine.disabled = c.grid === 'none';
    zoneBounds.value = c.zoneBounds;
    theme.value = c.theme;
    state.value = c.state;
    decor.checked = c.decor;
    environment.value = c.environment;
  };

  // Dernier nombre de salles rondes imposé (null : jamais) et nombre de rondes du plan affiché (montré grisé
  // en Auto, comme la valeur effective ; vide tant qu'inconnu). Décocher Auto repart du nombre imposé
  // précédent, sinon du nombre affiché : en Rectangulaires, 0, qui donne le même plan qu'Auto.
  let roundValue: number | null = null;
  let roundCount: number | null = null;
  const readMix = (): DoorMix => ({
    locked: Number(mix.locked.range.value),
    secret: Number(mix.secret.range.value),
    portcullis: Number(mix.portcullis.range.value),
    arch: Number(mix.arch.range.value),
  });
  const syncMix = (m: DoorMix): void => {
    for (const k of DOOR_MIX_KEYS) {
      mix[k].range.value = String(m[k]);
      mix[k].value.textContent = t('format.percent', { value: m[k] });
    }
  };
  // Le curseur garde l'échelle 0–100 (les autres ne bougent pas à l'écran) ; sa valeur est bornée par
  // doorMixCaps : il s'arrête là où la somme atteindrait 100 %.
  const clampMix = (k: keyof DoorMix): void => {
    const cap = doorMixCaps(readMix())[k];
    if (Number(mix[k].range.value) > cap) mix[k].range.value = String(cap);
  };
  const read = (): GenerationParams => ({
    seed: seed.value,
    roomCount: Number(rooms.value),
    connectionPreference: pref.value as ConnectionPreference,
    corridorCount: auto.checked ? 'auto' : Math.max(0, Math.floor(Number(corr.value)) || 0),
    entrance: entrance.disabled ? storedEntrance : (entrance.value as EntrancePosition),
    loopRate: Number(loops.value),
    roomShapes: shapes.value as GenerationParams['roomShapes'],
    roundRooms: roundAuto.checked ? 'auto' : Math.max(0, Math.floor(Number(round.value)) || 0),
    doorMix: readMix(),
    passageDoors: Number(passage.value),
    bigRooms: Math.max(0, Math.floor(Number(bigCount.value)) || 0),
    bigRoomSize: bigSize.value as GenerationParams['bigRoomSize'],
    symmetric: symmetric.checked,
    footprint: footprint.value as Footprint,
  });

  const syncRound = (p: GenerationParams): void => {
    roundAuto.checked = p.roundRooms === 'auto';
    if (p.roundRooms !== 'auto') roundValue = p.roundRooms;
    // De 0 au nombre de salles ; un nombre au-delà (lien partagé) reste affiché tel qu'utilisé.
    round.max = String(Math.max(p.roomCount, roundValue ?? 0));
    const locked = lockedInShapes(p.roomShapes, p.symmetric);
    roundAuto.disabled = locked.round;
    round.disabled = roundAuto.checked || locked.round;
  };
  // Modes de grotte : connexion et couloirs grisés (ignorés par la génération, 3b §5.5).
  const syncLocks = (p: GenerationParams): void => {
    const locked = lockedInShapes(p.roomShapes, p.symmetric);
    const { connection } = locked;
    pref.disabled = connection;
    auto.disabled = connection;
    bigCount.disabled = locked.big;
    bigSize.disabled = locked.big || p.bigRooms === 0;
    passage.disabled = locked.passage;
    symmetric.disabled = locked.symmetric;
    footprint.disabled = locked.symmetric || !p.symmetric;
    corr.disabled = connection || p.corridorCount === 'auto';
    // Réglage sans effet dans le mode courant : masqué, libellé compris (refonte UI §8).
    const visible = panelVisibility(p);
    for (const id of Object.keys(fieldWraps) as PanelFieldId[]) fieldWraps[id].hidden = !visible[id];
    const byLevel = levelVisibility(level);
    fieldWraps.footprint.hidden ||= !byLevel.footprint;
    fieldWraps.environment.hidden ||= !byLevel.environment;
    entranceWrap.hidden = !byLevel.entrance;
  };
  // Modes en grottes masqués sur un étage ; le nouveau donjon n'a de sens qu'avec plusieurs niveaux.
  const syncLevel = (): void => {
    const shown = new Set<string>(panelRoomShapes(level));
    for (const o of shapes.options) o.hidden = !shown.has(o.value);
    newDungeon.hidden = !level.multiLevel;
  };
  const roundShown = (p: GenerationParams): string =>
    p.roundRooms !== 'auto' ? String(p.roundRooms) : roundCount === null ? '' : String(roundCount);

  const sync = (p: GenerationParams): void => {
    environment.disabled = !p.symmetric;
    symmetric.checked = symmetricChecked(p.roomShapes, p.symmetric, symmetric.checked);
    footprint.value = p.footprint;
    shapes.value = p.roomShapes;
    passage.value = String(p.passageDoors);
    passageValue.textContent = t('format.percent', { value: p.passageDoors });
    bigCount.value = String(p.bigRooms);
    bigSize.value = p.bigRoomSize;
    syncRound(p);
    round.value = roundShown(p);
    syncMix(p.doorMix);
    seed.value = p.seed;
    seedValue.textContent = p.seed;
    rooms.value = roomsRange.value = String(p.roomCount);
    pref.value = p.connectionPreference;
    const max = maxCorridors(p);
    auto.checked = p.corridorCount === 'auto';
    // Un nombre explicite au-delà du max (ex. lien partagé) reste affiché tel qu'utilisé.
    corr.max = String(p.corridorCount === 'auto' ? max : Math.max(max, p.corridorCount));
    corr.value = String(p.corridorCount === 'auto' ? max : p.corridorCount);
    storedEntrance = p.entrance;
    const shownEntrance = entranceDisplay(level, p.entrance);
    entrance.value = shownEntrance.value;
    entrance.disabled = shownEntrance.locked;
    entrance.title = shownEntrance.locked ? t('hint.entranceFrozen') : '';
    loops.value = String(p.loopRate);
    loopsValue.textContent = t('format.percent', { value: Math.round(p.loopRate * 100) });
    syncLocks(p);
  };

  // Pendant la saisie (`input`), on régénère sans réécrire les champs texte/nombre ;
  // la resynchronisation sur les valeurs normalisées se fait au `change`.
  const scheduler = createScheduler(150);
  // Réglages lus dans les champs au moment de l'appel (les champs sont la source de vérité).
  const readParams = (clampCorridors: boolean, clampRound: boolean): GenerationParams => {
    const p = levelParams(normalizeParams(read()), level);
    if (clampCorridors && p.corridorCount !== 'auto') p.corridorCount = Math.min(p.corridorCount, maxCorridors(p));
    if (clampRound && p.roundRooms !== 'auto') p.roundRooms = Math.min(p.roundRooms, p.roomCount);
    return p;
  };
  const emit = (resync: boolean, opts: { clampCorridors?: boolean; clampRound?: boolean; deferred?: boolean } = {}): void => {
    const { clampCorridors = false, clampRound = false, deferred = !resync } = opts;
    const p = readParams(clampCorridors, clampRound);
    if (resync) sync(p);
    else {
      loopsValue.textContent = t('format.percent', { value: Math.round(p.loopRate * 100) });
      corr.max = String(p.corridorCount === 'auto' ? maxCorridors(p) : Math.max(maxCorridors(p), p.corridorCount));
      syncRound(p);
      syncMix(p.doorMix);
      passageValue.textContent = t('format.percent', { value: p.passageDoors });
      syncLocks(p);
      environment.disabled = !p.symmetric;
    }
    // `input` : on attend une pause, puis réglages et rendu sont relus ensemble sur le niveau alors affiché ;
    // `change` : tout de suite, l'attente en cours est annulée.
    if (deferred) scheduler.later(() => onChange(readParams(clampCorridors, clampRound), readRender()));
    else scheduler.now(() => onChange(p, readRender()));
  };

  seed.addEventListener('input', () => {
    seedValue.textContent = seed.value;
    emit(false);
  });
  // Seed vide : on n'intervient pas pendant la saisie, mais à la validation on en tire une au hasard (§5.3).
  seed.addEventListener('change', () => {
    seed.value = resolveSeed(seed.value, randomSeed);
    emit(true);
  });
  for (const c of [rooms, corr, bigCount]) {
    c.addEventListener('input', () => emit(false, { clampCorridors: c === corr }));
    c.addEventListener('change', () => emit(true, { clampCorridors: c === corr }));
  }
  for (const c of [pref, auto, entrance, loops, shapes, bigSize, symmetric, footprint]) c.addEventListener('change', () => emit(true));
  passage.addEventListener('input', () => emit(false));
  passage.addEventListener('change', () => emit(true));
  roundAuto.addEventListener('change', () => {
    if (!roundAuto.checked) round.value = String(roundValue ?? roundCount ?? 0);
    emit(true);
  });
  round.addEventListener('input', () => emit(false, { clampRound: true }));
  round.addEventListener('change', () => emit(true, { clampRound: true }));
  for (const k of DOOR_MIX_KEYS) {
    mix[k].range.addEventListener('input', () => {
      clampMix(k);
      emit(false);
    });
    mix[k].range.addEventListener('change', () => {
      clampMix(k);
      emit(true);
    });
  }
  roomsRange.addEventListener('input', () => {
    rooms.value = roomsRange.value;
    emit(true, { deferred: true });
  });
  editSeed.addEventListener('click', () => {
    seedRow.hidden = !seedRow.hidden;
    if (!seedRow.hidden) seed.focus();
  });
  reroll.addEventListener('click', () => hooks.onReroll());
  back.addEventListener('click', () => hooks.onBack());
  newDungeon.addEventListener('click', () => hooks.onNewDungeon());

  // Lieu (refonte UI §5) : sa forme de plan par défaut écrase les réglages de forme, seulement sur ce changement.
  theme.addEventListener('change', () => {
    const r = readRender();
    syncRender(r);
    const next = applyPlacePreset(normalizeParams(read()), r.theme, level);
    // la case suit le lieu (sinon une case cochée par un lieu symétrique resterait cochée, cachée, sous une grotte)
    if (r.theme !== 'none') symmetric.checked = next.symmetric;
    sync(next);
    emit(true);
  });
  // rendu seul (état compris, 5a §9) : le plan n'est pas régénéré (`computeView` garde le même plan)
  for (const c of [style, rock, grid, gridLine, zoneBounds, state, decor, environment]) {
    c.addEventListener('change', () => {
      const r = readRender();
      syncRender(r);
      scheduler.now(() => onChange(levelParams(normalizeParams(read()), level), r));
    });
  }

  const roomsRow = el('div', { className: 'row' });
  roomsRow.append(roomsRange, rooms);
  const corrRow = el('div', { className: 'row' });
  const autoLabel = el('label', { className: 'inline' });
  autoLabel.append(auto, el('span', { textContent: t('label.corridorAuto') }));
  corrRow.append(autoLabel, corr);
  const roundRow = el('div', { className: 'row' });
  const roundAutoLabel = el('label', { className: 'inline' });
  roundAutoLabel.append(roundAuto, el('span', { textContent: t('label.roundAuto') }));
  roundRow.append(roundAutoLabel, round);
  const mixFields = DOOR_MIX_KEYS.map((k) => {
    const row = el('div', { className: 'row' });
    row.append(mix[k].range, mix[k].value);
    return field(t(`label.doorMix.${k}`), row);
  });
  const decorLabel = el('label', { className: 'inline field' });
  decorLabel.append(decor, el('span', { textContent: t('label.decor') }));
  const rockLabel = el('label', { className: 'inline field' });
  rockLabel.append(rock, el('span', { textContent: t('label.rockTone') }));
  const passageRow = el('div', { className: 'row' });
  passageRow.append(passage, passageValue);
  const bigRow = el('div', { className: 'row' });
  bigRow.append(bigCount, bigSize);
  const seedRow = el('div', { className: 'row' });
  seedRow.append(seed);
  seedRow.hidden = true;
  const symmetricLabel = el('label', { className: 'inline field' });
  symmetricLabel.append(symmetric, el('span', { textContent: t('label.symmetric') }));
  const loopsRow = el('div', { className: 'row' });
  loopsRow.append(loops, loopsValue);

  const entranceWrap = field(t('label.entrance'), entrance);
  const fieldWraps: Record<PanelFieldId, HTMLElement> = {
    symmetric: symmetricLabel,
    footprint: field(t('label.footprint'), footprint),
    environment: field(t('label.environment'), environment),
    zoneBounds: field(t('label.zoneBounds'), zoneBounds),
    connection: field(t('label.connectionPreference'), pref),
    corridors: field(t('label.corridorCount'), corrRow),
    round: field(t('label.roundRooms'), roundRow),
    big: field(t('label.bigRooms'), bigRow),
    passage: field(t('label.passageDoors'), passageRow),
  };

  // Bloc du haut (refonte UI §6) : salles, lieu, symétrique, état, dessin, tirages, ligne de seed.
  const drawRow = el('div', { className: 'row draw-row' });
  drawRow.append(reroll, back);
  const seedLine = el('div', { className: 'seed-line' });
  seedLine.append(el('span', { textContent: t('label.seedLine') }), seedValue, editSeed);
  const newDungeonLine = el('div', { className: 'seed-line new-dungeon-line' });
  newDungeonLine.append(newDungeon);
  const top = el('div', { className: 'top' });
  top.append(
    field(t('label.roomCount'), roomsRow),
    field(t('label.theme'), theme),
    fieldWraps.symmetric,
    field(t('label.state'), state),
    field(t('label.style'), style),
    drawRow,
    seedLine,
    seedRow,
    newDungeonLine,
  );

  // Volets repliables (refonte UI §7), fermés par défaut ; leur état ouvert est mémorisé.
  const opened = loadPanels();
  const section = (id: PanelSection, ...children: HTMLElement[]): { details: HTMLDetailsElement; body: HTMLElement } => {
    const details = el('details', { className: 'section', open: opened[id] });
    const body = el('div', { className: 'section-body' });
    body.append(...children);
    details.append(el('summary', { textContent: t(`section.${id}`) }), body);
    details.addEventListener('toggle', () => savePanel(id, details.open));
    return { details, body };
  };
  const plan = section(
    'plan',
    field(t('label.roomShapes'), shapes),
    fieldWraps.footprint,
    entranceWrap,
    field(t('label.loopRate'), loopsRow),
    fieldWraps.round,
    fieldWraps.big,
    fieldWraps.environment,
    decorLabel,
    field(t('label.grid'), grid),
    field(t('label.gridLine'), gridLine),
    rockLabel,
    fieldWraps.zoneBounds,
    fieldWraps.connection,
    fieldWraps.corridors,
  );
  const doors = section('doors', ...mixFields, fieldWraps.passage);
  const exportSection = section('export');

  root.replaceChildren(el('h1', { textContent: t('app.title') }), top, plan.details, doors.details, exportSection.details);
  syncLevel();
  sync(initial.params);
  syncRender(initial.render);

  return {
    set(p, r, l) {
      // une saisie en attente visait la vue qu'on remplace : elle ne s'appliquerait plus qu'à la mauvaise
      scheduler.cancel();
      if (l) {
        level = l;
        syncLevel();
      }
      sync(p);
      syncRender(r);
    },
    /** Nombre de salles rondes du plan affiché, montré dans le champ grisé en Auto. */
    showRoundCount(n) {
      roundCount = n;
      if (roundAuto.checked) round.value = n === null ? '' : String(n);
    },
    setBackEnabled(on) {
      back.disabled = !on;
    },
    exportRoot: exportSection.body,
  };
}
