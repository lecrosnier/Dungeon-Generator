import type { EntrancePosition, GenerationParams } from '../core/model';
import { maxCorridors, normalizeParams } from '../core/params';
import { t, type MessageKey } from '../i18n';
import { STYLE_IDS, normalizeRender, type GridKind, type GridLine, type RenderOptions, type StyleId } from '../render/options';
import { resolveSeed } from './app';
import { randomSeed } from './seed';

const ENTRANCES: readonly EntrancePosition[] = ['edge-n', 'edge-s', 'edge-e', 'edge-w', 'edge-any', 'center'];
type ConnectionPreference = GenerationParams['connectionPreference'];
const GRIDS: readonly GridKind[] = ['none', 'square', 'hex'];
const GRID_LINES: readonly GridLine[] = ['dots', 'dashes'];
const PREFERENCES: readonly ConnectionPreference[] = ['corridor', 'direct'];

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
  initial: { params: GenerationParams; render: RenderOptions },
  onChange: (p: GenerationParams, r: RenderOptions) => void,
): { set(p: GenerationParams, r: RenderOptions): void } {
  const seed = el('input', { type: 'text', autocomplete: 'off', spellcheck: false });
  const randomBtn = el('button', { type: 'button', textContent: t('button.randomSeed') });
  const rooms = el('input', { type: 'number', min: '2', max: '60', step: '1' });
  const roomsRange = el('input', { type: 'range', min: '2', max: '60', step: '1' });
  const pref = select(PREFERENCES);
  const auto = el('input', { type: 'checkbox' });
  const corr = el('input', { type: 'number', min: '0', step: '1' });
  const entrance = select(ENTRANCES);
  const loops = el('input', { type: 'range', min: '0', max: '0.5', step: '0.05' });
  const loopsValue = el('output');

  const style = select(STYLE_IDS, 'style.');
  const rock = el('input', { type: 'checkbox' });
  const grid = select(GRIDS, 'grid.');
  const gridLine = select(GRID_LINES, 'gridLine.');

  const readRender = (): RenderOptions =>
    normalizeRender({ style: style.value as StyleId, rockTone: rock.checked, grid: grid.value as GridKind, gridLine: gridLine.value as GridLine });
  const syncRender = (r: RenderOptions): void => {
    style.value = r.style;
    rock.checked = r.rockTone;
    grid.value = r.grid;
    gridLine.value = r.gridLine;
    gridLine.disabled = r.grid === 'none';
  };

  // Formes, salles rondes et types de portes : pas encore de contrôle (tâche d'interface) ; on conserve les valeurs reçues.
  let roomShapes = initial.params.roomShapes;
  let roundRooms = initial.params.roundRooms;
  let doorMix = initial.params.doorMix;
  const read = (): GenerationParams => ({
    seed: seed.value,
    roomCount: Number(rooms.value),
    connectionPreference: pref.value as ConnectionPreference,
    corridorCount: auto.checked ? 'auto' : Math.max(0, Math.floor(Number(corr.value)) || 0),
    entrance: entrance.value as EntrancePosition,
    loopRate: Number(loops.value),
    roomShapes,
    roundRooms,
    doorMix,
  });

  const sync = (p: GenerationParams): void => {
    roomShapes = p.roomShapes;
    roundRooms = p.roundRooms;
    doorMix = p.doorMix;
    seed.value = p.seed;
    rooms.value = roomsRange.value = String(p.roomCount);
    pref.value = p.connectionPreference;
    const max = maxCorridors(p);
    auto.checked = p.corridorCount === 'auto';
    // Un nombre explicite au-delà du max (ex. lien partagé) reste affiché tel qu'utilisé.
    corr.max = String(p.corridorCount === 'auto' ? max : Math.max(max, p.corridorCount));
    corr.disabled = auto.checked;
    corr.value = String(p.corridorCount === 'auto' ? max : p.corridorCount);
    entrance.value = p.entrance;
    loops.value = String(p.loopRate);
    loopsValue.textContent = t('format.percent', { value: Math.round(p.loopRate * 100) });
  };

  // Pendant la saisie (`input`), on régénère sans réécrire les champs texte/nombre ;
  // la resynchronisation sur les valeurs normalisées se fait au `change`.
  const emit = (resync: boolean, clampCorridors = false): void => {
    const p = normalizeParams(read());
    if (clampCorridors && p.corridorCount !== 'auto') p.corridorCount = Math.min(p.corridorCount, maxCorridors(p));
    if (resync) sync(p);
    else {
      loopsValue.textContent = t('format.percent', { value: Math.round(p.loopRate * 100) });
      corr.max = String(p.corridorCount === 'auto' ? maxCorridors(p) : Math.max(maxCorridors(p), p.corridorCount));
    }
    onChange(p, readRender());
  };

  seed.addEventListener('input', () => emit(false));
  // Seed vide : on n'intervient pas pendant la saisie, mais à la validation on en tire une au hasard (§5.3).
  seed.addEventListener('change', () => {
    seed.value = resolveSeed(seed.value, randomSeed);
    emit(true);
  });
  for (const c of [rooms, corr]) {
    c.addEventListener('input', () => emit(false, c === corr));
    c.addEventListener('change', () => emit(true, c === corr));
  }
  for (const c of [pref, auto, entrance, loops]) c.addEventListener('change', () => emit(true));
  roomsRange.addEventListener('input', () => {
    rooms.value = roomsRange.value;
    emit(true);
  });
  randomBtn.addEventListener('click', () => {
    seed.value = randomSeed();
    emit(true);
  });

  for (const c of [style, rock, grid, gridLine]) {
    c.addEventListener('change', () => {
      const r = readRender();
      syncRender(r);
      onChange(normalizeParams(read()), r);
    });
  }

  const seedRow = el('div', { className: 'row' });
  seedRow.append(seed, randomBtn);
  const roomsRow = el('div', { className: 'row' });
  roomsRow.append(roomsRange, rooms);
  const corrRow = el('div', { className: 'row' });
  const autoLabel = el('label', { className: 'inline' });
  autoLabel.append(auto, el('span', { textContent: t('label.corridorAuto') }));
  corrRow.append(autoLabel, corr);
  const rockLabel = el('label', { className: 'inline field' });
  rockLabel.append(rock, el('span', { textContent: t('label.rockTone') }));
  const loopsRow = el('div', { className: 'row' });
  loopsRow.append(loops, loopsValue);

  root.replaceChildren(
    el('h1', { textContent: t('app.title') }),
    field(t('label.seed'), seedRow),
    field(t('label.roomCount'), roomsRow),
    field(t('label.connectionPreference'), pref),
    field(t('label.corridorCount'), corrRow),
    field(t('label.entrance'), entrance),
    field(t('label.loopRate'), loopsRow),
    el('h2', { textContent: t('section.render') }),
    field(t('label.style'), style),
    rockLabel,
    field(t('label.grid'), grid),
    field(t('label.gridLine'), gridLine),
  );
  sync(initial.params);
  syncRender(initial.render);

  return {
    set(p, r) {
      sync(p);
      syncRender(r);
    },
  };
}
