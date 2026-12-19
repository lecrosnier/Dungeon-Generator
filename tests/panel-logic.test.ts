import { describe, expect, test } from 'vitest';
import { normalizeParams } from '../src/core/params';
import type { DungeonStack as Stack } from '../src/core/stack';
import { doorMixCaps } from '../src/ui/doorMix';
import { levelTabs } from '../src/ui/levelTabs';
import { entranceDisplay, levelVisibility, panelLevel, panelRoomShapes } from '../src/ui/panel';
import { applyPlacePreset, levelParams } from '../src/ui/placePresets';

test('doorMixCaps : maximum de chaque curseur = 100 − somme des autres', () => {
  expect(doorMixCaps({ locked: 0, secret: 0, portcullis: 0, arch: 0 })).toEqual({ locked: 100, secret: 100, portcullis: 100, arch: 100 });
  expect(doorMixCaps({ locked: 30, secret: 20, portcullis: 0, arch: 10 })).toEqual({ locked: 70, secret: 60, portcullis: 40, arch: 50 });
  expect(doorMixCaps({ locked: 100, secret: 0, portcullis: 0, arch: 0 })).toEqual({ locked: 100, secret: 0, portcullis: 0, arch: 0 });
  // somme déjà à 100 : chaque curseur peut seulement garder sa valeur ou baisser
  const full = { locked: 25, secret: 25, portcullis: 25, arch: 25 };
  expect(doorMixCaps(full)).toEqual(full);
});

test('panneau : cinq formes ; Connexion préférée et Nombre de couloirs grisés dans les modes de grotte', async () => {
  const { PANEL_ROOM_SHAPES, lockedInShapes } = await import('../src/ui/panel');
  expect(PANEL_ROOM_SHAPES).toEqual(['rect', 'varied', 'caves', 'cavern', 'mixed']);
  const free = { big: false, passage: false };
  expect(lockedInShapes('rect')).toEqual({ connection: false, round: false, symmetric: false, ...free });
  expect(lockedInShapes('varied')).toEqual({ connection: false, round: false, symmetric: false, ...free });
  expect(lockedInShapes('caves')).toEqual({ connection: true, round: true, symmetric: true, ...free });
  expect(lockedInShapes('cavern')).toEqual({ connection: true, round: true, symmetric: true, ...free });
  // Mixte : les salles taillées peuvent être rondes
  expect(lockedInShapes('mixed')).toEqual({ connection: true, round: false, symmetric: true, ...free });
});

test('panneau : plan symétrique grise connexion, couloirs, rondes, grandes salles et portes de passage', async () => {
  const { lockedInShapes, PANEL_FOOTPRINTS } = await import('../src/ui/panel');
  const { t } = await import('../src/i18n');
  expect(lockedInShapes('rect', true)).toEqual({ connection: true, round: true, symmetric: false, big: true, passage: true });
  expect(lockedInShapes('varied', true)).toEqual({ connection: true, round: true, symmetric: false, big: true, passage: true });
  // un lien portant sym=1 en Grottes : la case reste grisée, le reste suit les grottes
  expect(lockedInShapes('caves', true).symmetric).toBe(true);
  expect(PANEL_FOOTPRINTS).toEqual(['auto', 'rect', 't', 'cross', 'u']);
  expect(PANEL_FOOTPRINTS.map((k) => t(`option.footprint.${k}`))).toEqual(['Auto', 'Rectangle', 'En T', 'En croix', 'En U']);
  expect(t('label.symmetric')).toBe('Symétrique');
  expect(t('label.footprint')).toBe('Emprise');
});

test('panneau : menus Thème et État, lus et écrits avec le rendu', async () => {
  const { PANEL_THEMES, PANEL_STATES, renderFromControls, renderToControls } = await import('../src/ui/panel');
  const { normalizeRender } = await import('../src/render/options');
  const { t } = await import('../src/i18n');
  expect(PANEL_THEMES).toEqual(['none', 'castle', 'crypt', 'sewer', 'cave', 'temple', 'dwarf', 'goblin', 'dragon', 'wizard', 'mine', 'elven', 'flotilla']);
  expect(PANEL_STATES).toEqual(['active', 'ruined', 'webs', 'flooded', 'occupied', 'blockade']);
  expect(PANEL_THEMES.map((k) => t(`option.theme.${k}`))).toEqual(['Aucun', 'Château', 'Crypte', 'Égouts', 'Caverne', 'Temple', 'Forteresse naine', 'Repaire gobelin', 'Antre de dragon', 'Tour de sorcier', 'Mine', 'Demeure elfique', 'Flottille indépendantiste']);
  expect(PANEL_STATES.map((k) => t(`option.state.${k}`))).toEqual(['En activité', "À l'abandon", 'Envahi par les araignées', 'Inondé', 'Occupé par des monstres', 'Sous blocus']);
  const r = normalizeRender({ style: 'plain', theme: 'sewer', state: 'webs' });
  const c = renderToControls(r);
  expect(c.theme).toBe('sewer');
  expect(c.state).toBe('webs');
  expect(renderFromControls(c)).toEqual(r);
  expect(c.decor).toBe(true);
  expect(renderFromControls({ ...c, decor: false }).decor).toBe(false);
  expect(renderFromControls({ ...c, theme: 'none', state: 'active' })).toEqual({ ...r, theme: 'none', state: 'active' });
});

test('panneau : menu Environnement, lu et écrit avec le rendu (style symétrique §6 bis)', async () => {
  const { renderFromControls, renderToControls } = await import('../src/ui/panel');
  const { ENVIRONMENTS, normalizeRender } = await import('../src/render/options');
  const { t } = await import('../src/i18n');
  expect(ENVIRONMENTS.map((k) => t(`option.environment.${k}`))).toEqual(['Souterrain', 'Herbe', 'Dallage', 'Terre battue']);
  for (const environment of ENVIRONMENTS) {
    const r = normalizeRender({ environment });
    expect(renderToControls(r).environment).toBe(environment);
    expect(renderFromControls(renderToControls(r))).toEqual(r);
  }
  expect(renderFromControls({ ...renderToControls(normalizeRender({})), environment: 'lave' }).environment).toBe('underground');
});

test('symmetricChecked : la case garde le choix de l\'utilisateur en mode de grotte', async () => {
  const { symmetricChecked } = await import('../src/ui/panel');
  expect(symmetricChecked('caves', false, true)).toBe(true);
  expect(symmetricChecked('mixed', false, true)).toBe(true);
  expect(symmetricChecked('cavern', false, false)).toBe(false);
  expect(symmetricChecked('rect', true, false)).toBe(true);
  expect(symmetricChecked('varied', false, true)).toBe(false);
});

test('panelVisibility : masqué = verrouillé, footprint/environment si symétrique, zoneBounds en grotte', async () => {
  const { panelVisibility } = await import('../src/ui/panel');
  const { normalizeParams } = await import('../src/core/params');
  const p = (o: object) => ({ ...normalizeParams({ seed: 's' }), ...o }) as ReturnType<typeof normalizeParams>;
  expect(panelVisibility(p({ roomShapes: 'rect', symmetric: false }))).toEqual({
    symmetric: true, footprint: false, environment: false, zoneBounds: false, connection: true, corridors: true, round: true, big: true, passage: true,
  });
  expect(panelVisibility(p({ roomShapes: 'rect', symmetric: true }))).toEqual({
    symmetric: true, footprint: true, environment: true, zoneBounds: false, connection: false, corridors: false, round: false, big: false, passage: false,
  });
  expect(panelVisibility(p({ roomShapes: 'caves', symmetric: false }))).toEqual({
    symmetric: false, footprint: false, environment: false, zoneBounds: true, connection: false, corridors: false, round: false, big: true, passage: true,
  });
  const m = panelVisibility(p({ roomShapes: 'mixed', symmetric: false }));
  expect(m.round).toBe(true);
  expect(m.symmetric).toBe(false);
  expect(m.zoneBounds).toBe(true);
});

test('panelsOpen : état des volets lu de dg.panels, fermés si absent ou illisible (refonte UI §7)', async () => {
  const { panelsOpen, PANELS_KEY } = await import('../src/ui/panel');
  expect(PANELS_KEY).toBe('dg.panels');
  const closed = { plan: false, doors: false, export: false };
  expect(panelsOpen(null)).toEqual(closed);
  expect(panelsOpen('{pas du json')).toEqual(closed);
  expect(panelsOpen('null')).toEqual(closed);
  expect(panelsOpen('42')).toEqual(closed);
  expect(panelsOpen('{"plan":"oui","doors":1}')).toEqual(closed);
  expect(panelsOpen('{"plan":true,"export":true}')).toEqual({ plan: true, doors: false, export: true });
});

test('lieux de grotte : le préréglage remet « Symétrique » à faux, les lieux symétriques à vrai', async () => {
  const { applyPlacePreset } = await import('../src/ui/placePresets');
  const base = { symmetric: true } as never;
  for (const th of ['cave', 'dragon', 'mine', 'goblin'] as const) expect(applyPlacePreset(base, th).symmetric).toBe(false);
  expect(applyPlacePreset({ symmetric: false } as never, 'castle').symmetric).toBe(true);
});

describe('multi-niveaux : onglets et réglages par niveau (spec multi-niveaux §10)', () => {
  const spec = (floor: number, o: object = {}) => ({
    floor, params: normalizeParams({ seed: `s${floor}`, ...o }),
    ambiance: { theme: 'none' as const, state: 'active' as const, decor: true, environment: 'underground' as const }, retouchesQuery: '',
  });
  const stack = (floors: number[], o: Record<number, object> = {}): Stack => ({ levels: floors.map((f) => spec(f, o[f])), stairways: [] });

  test('un seul niveau : seulement « + étage » et « + sous-sol »', () => {
    expect(levelTabs(stack([0]), 0)).toEqual({ tabs: [], canAddUp: true, canAddDown: true });
  });
  test('onglets du plus haut au plus bas ; croix sur le plus haut et le plus bas, jamais sur le rez-de-chaussée', () => {
    expect(levelTabs(stack([1, 0, -1]), -1).tabs).toEqual([
      { floor: 1, name: 'Étage 1', selected: false, removable: true },
      { floor: 0, name: 'Rez-de-chaussée', selected: false, removable: false },
      { floor: -1, name: 'Sous-sol 1', selected: true, removable: true },
    ]);
    expect(levelTabs(stack([2, 1, 0]), 0).tabs.map((x) => x.removable)).toEqual([true, false, false]);
    expect(levelTabs(stack([0, -1, -2]), 0).tabs.map((x) => x.removable)).toEqual([false, false, true]);
  });
  test('5 niveaux : boutons d\'ajout désactivés', () => {
    const m = levelTabs(stack([2, 1, 0, -1, -2]), 0);
    expect(m.canAddUp).toBe(false);
    expect(m.canAddDown).toBe(false);
    expect(levelTabs(stack([1, 0, -1, -2]), 0).canAddUp).toBe(true);
  });

  test('contexte du niveau : Symétrique jamais verrouillée (choix B), contour figé avec des voisins', () => {
    const s = stack([2, 1, 0, -1], { 0: { symmetric: true }, 1: { symmetric: true } });
    expect(panelLevel(s, 1)).toEqual({ floor: 1, contourFrozen: true, multiLevel: true });
    expect(panelLevel(s, 2)).toEqual({ floor: 2, contourFrozen: true, multiLevel: true });
    // seul : contour libre, sauf s'il est resté figé après le retrait d'un voisin
    expect(panelLevel(stack([0]), 0)).toEqual({ floor: 0, contourFrozen: false, multiLevel: false });
    const lone = stack([0]);
    lone.levels[0]!.contour = { kind: 'zone', rect: { x: 0, y: 0, w: 20, h: 20 } };
    expect(panelLevel(lone, 0).contourFrozen).toBe(true);
  });
  test('Entrée masquée hors rez-de-chaussée, Environnement masqué sur un sous-sol, Emprise masquée quand le contour est figé', () => {
    const base = { contourFrozen: false, multiLevel: true };
    expect(levelVisibility({ ...base, floor: 0 })).toEqual({ entrance: true, environment: true, footprint: true });
    expect(levelVisibility({ ...base, floor: 1 })).toEqual({ entrance: false, environment: true, footprint: true });
    expect(levelVisibility({ ...base, floor: -1 })).toEqual({ entrance: false, environment: false, footprint: true });
    expect(levelVisibility({ ...base, floor: 0, contourFrozen: true }).footprint).toBe(false);
  });
  test('Entrée grisée et côté réel affiché quand le contour du rez-de-chaussée est figé avec un côté', () => {
    const s = stack([1, 0], { 0: { symmetric: true } });
    s.levels.find((l) => l.floor === 0)!.contour = { kind: 'bands', bands: [], side: 'e', origin: { x: 0, y: 0 } };
    const lv = panelLevel(s, 0);
    expect(lv.frozenSide).toBe('e');
    expect(entranceDisplay(lv, 'edge-n')).toEqual({ value: 'edge-e', locked: true });
    // zone sans côté : comportement actuel
    const z = stack([0]);
    z.levels[0]!.contour = { kind: 'zone', rect: { x: 0, y: 0, w: 20, h: 20 } };
    expect(entranceDisplay(panelLevel(z, 0), 'edge-n')).toEqual({ value: 'edge-n', locked: false });
    // non figé, ou étage : inchangé
    expect(entranceDisplay(panelLevel(stack([0]), 0), 'center')).toEqual({ value: 'center', locked: false });
    expect(panelLevel(s, 1).frozenSide).toBeUndefined();
  });
  test('modes en grottes masqués sur un étage', () => {
    const at = (floor: number) => ({ floor, contourFrozen: false, multiLevel: true });
    expect(panelRoomShapes(at(0))).toEqual(['rect', 'varied', 'caves', 'cavern', 'mixed']);
    expect(panelRoomShapes(at(-2))).toEqual(['rect', 'varied', 'caves', 'cavern', 'mixed']);
    expect(panelRoomShapes(at(1))).toEqual(['rect', 'varied']);
  });
  test('réglages ramenés aux règles du niveau : étage jamais en grottes, Symétrique au choix du MJ', () => {
    const up = { floor: 1, contourFrozen: true, multiLevel: true };
    const p = normalizeParams({ seed: 'x' });
    // un lieu en grottes sur un étage prend « Variées »
    expect(applyPlacePreset(p, 'dragon', up).roomShapes).toBe('varied');
    expect(applyPlacePreset(p, 'cave', up).roomShapes).toBe('varied');
    expect(applyPlacePreset(p, 'dragon').roomShapes).toBe('caves');
    expect(applyPlacePreset(p, 'dragon', { ...up, floor: -1 }).roomShapes).toBe('caves');
    // un lieu non symétrique décoche Symétrique, même au-dessus d'un symétrique
    expect(applyPlacePreset({ ...p, symmetric: true }, 'dwarf', up).symmetric).toBe(false);
    expect(levelParams({ ...p, roomShapes: 'mixed' }, up).roomShapes).toBe('varied');
    expect(levelParams({ ...p, symmetric: false }, up).symmetric).toBe(false);
    const ground = { ...up, floor: 0 };
    expect(levelParams({ ...p, roomShapes: 'mixed' }, ground)).toEqual({ ...p, roomShapes: 'mixed' });
  });
});

test('levelChangeView : lien calculé identique à la vue affichée ⇒ null (ni recalcul ni remplacement)', async () => {
  const { computeView, levelChangeView } = await import('../src/ui/app');
  const view = computeView('seed=abc&rooms=6', () => 'x');
  expect(levelChangeView(view, view.params, view.render, () => 'x')).toBeNull();
  const changed = levelChangeView(view, { ...view.params, seed: 'autre' }, view.render, () => 'x');
  expect(changed && !('error' in changed) && changed.params.seed).toBe('autre');
});
