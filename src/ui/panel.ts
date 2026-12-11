import type { DoorMix, EntrancePosition, GenerationParams } from '../core/model';
import { maxCorridors, normalizeParams } from '../core/params';
import { t, type MessageKey } from '../i18n';
import { STYLE_IDS, normalizeRender, type GridKind, type GridLine, type RenderOptions, type StyleId } from '../render/options';
import { resolveSeed } from './app';
import { DOOR_MIX_KEYS, doorMixCaps } from './doorMix';
import { randomSeed } from './seed';

const ENTRANCES: readonly EntrancePosition[] = ['edge-n', 'edge-s', 'edge-e', 'edge-w', 'edge-any', 'center'];
type ConnectionPreference = GenerationParams['connectionPreference'];
const GRIDS: readonly GridKind[] = ['none', 'square', 'hex'];
const GRID_LINES: readonly GridLine[] = ['dots', 'dashes'];
const PREFERENCES: readonly ConnectionPreference[] = ['corridor', 'direct'];
const ROOM_SHAPES: readonly GenerationParams['roomShapes'][] = ['rect', 'varied'];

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
): { set(p: GenerationParams, r: RenderOptions): void; showRoundCount(n: number | null): void } {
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
  const shapes = select(ROOM_SHAPES, 'roomShapes.');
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

  const readRender = (): RenderOptions =>
    normalizeRender({ style: style.value as StyleId, rockTone: rock.checked, grid: grid.value as GridKind, gridLine: gridLine.value as GridLine });
  const syncRender = (r: RenderOptions): void => {
    style.value = r.style;
    rock.checked = r.rockTone;
    grid.value = r.grid;
    gridLine.value = r.gridLine;
    gridLine.disabled = r.grid === 'none';
  };

  // Dernier nombre de salles rondes imposé (null : jamais) et nombre de rondes du plan affiché (montré grisé
  // en Auto, comme la valeur effective ; vide tant qu'inconnu). Décocher Auto repart du nombre imposé
  // précédent, sinon du nombre affiché : en Rectangulaires, 0, qui donne le même plan qu'Auto.
  let roundValue: number | null = null;
  // Réglages de 3b sans contrôle pour l'instant : gardés tels que reçus (lien partagé), relus tels quels.
  let pending: Pick<GenerationParams, 'passageDoors' | 'bigRooms' | 'bigRoomSize'> = {
    passageDoors: initial.params.passageDoors,
    bigRooms: initial.params.bigRooms,
    bigRoomSize: initial.params.bigRoomSize,
  };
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
    entrance: entrance.value as EntrancePosition,
    loopRate: Number(loops.value),
    roomShapes: shapes.value as GenerationParams['roomShapes'],
    roundRooms: roundAuto.checked ? 'auto' : Math.max(0, Math.floor(Number(round.value)) || 0),
    doorMix: readMix(),
    ...pending,
  });

  const syncRound = (p: GenerationParams): void => {
    roundAuto.checked = p.roundRooms === 'auto';
    if (p.roundRooms !== 'auto') roundValue = p.roundRooms;
    // De 0 au nombre de salles ; un nombre au-delà (lien partagé) reste affiché tel qu'utilisé.
    round.max = String(Math.max(p.roomCount, roundValue ?? 0));
    round.disabled = roundAuto.checked;
  };
  const roundShown = (p: GenerationParams): string =>
    p.roundRooms !== 'auto' ? String(p.roundRooms) : roundCount === null ? '' : String(roundCount);

  const sync = (p: GenerationParams): void => {
    pending = { passageDoors: p.passageDoors, bigRooms: p.bigRooms, bigRoomSize: p.bigRoomSize };
    shapes.value = p.roomShapes;
    syncRound(p);
    round.value = roundShown(p);
    syncMix(p.doorMix);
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
  const emit = (resync: boolean, clampCorridors = false, clampRound = false): void => {
    const p = normalizeParams(read());
    if (clampCorridors && p.corridorCount !== 'auto') p.corridorCount = Math.min(p.corridorCount, maxCorridors(p));
    if (clampRound && p.roundRooms !== 'auto') p.roundRooms = Math.min(p.roundRooms, p.roomCount);
    if (resync) sync(p);
    else {
      loopsValue.textContent = t('format.percent', { value: Math.round(p.loopRate * 100) });
      corr.max = String(p.corridorCount === 'auto' ? maxCorridors(p) : Math.max(maxCorridors(p), p.corridorCount));
      syncRound(p);
      syncMix(p.doorMix);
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
  for (const c of [pref, auto, entrance, loops, shapes]) c.addEventListener('change', () => emit(true));
  roundAuto.addEventListener('change', () => {
    if (!roundAuto.checked) round.value = String(roundValue ?? roundCount ?? 0);
    emit(true);
  });
  round.addEventListener('input', () => emit(false, false, true));
  round.addEventListener('change', () => emit(true, false, true));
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
  const roundRow = el('div', { className: 'row' });
  const roundAutoLabel = el('label', { className: 'inline' });
  roundAutoLabel.append(roundAuto, el('span', { textContent: t('label.roundAuto') }));
  roundRow.append(roundAutoLabel, round);
  const mixFields = DOOR_MIX_KEYS.map((k) => {
    const row = el('div', { className: 'row' });
    row.append(mix[k].range, mix[k].value);
    return field(t(`label.doorMix.${k}`), row);
  });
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
    field(t('label.roomShapes'), shapes),
    field(t('label.roundRooms'), roundRow),
    el('h3', { textContent: t('section.doors') }),
    ...mixFields,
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
    /** Nombre de salles rondes du plan affiché, montré dans le champ grisé en Auto. */
    showRoundCount(n) {
      roundCount = n;
      if (roundAuto.checked) round.value = n === null ? '' : String(n);
    },
  };
}
