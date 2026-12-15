import { expect, test } from 'vitest';
import { doorMixCaps } from '../src/ui/doorMix';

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
  expect(PANEL_THEMES).toEqual(['none', 'castle', 'crypt', 'sewer', 'cave', 'temple', 'dwarf', 'goblin', 'dragon', 'wizard', 'mine', 'elven']);
  expect(PANEL_STATES).toEqual(['active', 'ruined', 'webs', 'flooded', 'occupied']);
  expect(PANEL_THEMES.map((k) => t(`option.theme.${k}`))).toEqual(['Aucun', 'Château', 'Crypte', 'Égouts', 'Caverne', 'Temple', 'Forteresse naine', 'Repaire gobelin', 'Antre de dragon', 'Tour de sorcier', 'Mine', 'Demeure elfique']);
  expect(PANEL_STATES.map((k) => t(`option.state.${k}`))).toEqual(['En activité', "À l'abandon", 'Envahi par les araignées', 'Inondé', 'Occupé par des monstres']);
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
